/* CycleCare storage layer — IndexedDB هو المصدر الأساسي للبيانات،
   وlocalStorage طبقة قراءة متزامنة (cache) واحتياطي عند غياب IndexedDB.

   عند أول تحميل: ننتظر جاهزية IndexedDB، ثم:
   1) نقرأ كل قيمها إلى الذاكرة ونعكسها إلى localStorage (حتى تتفق القراءات
      المتزامنة مع المصدر الأساسي).
   2) نهاجر أي مفتاح موجود في localStorage فقط إلى IndexedDB.
   3) لا نطمس أي كتابة حدثت أثناء التحميل (pendingOps).

   المفاتيح الصغيرة التي تُقرأ بشكل متزامن داخل مُعترض fetch (توكنات المصادقة)
   تبقى في localStorage. */
"use strict";

(function () {
  const DB_NAME = "cyclecare_storage_v1";
  const STORE = "kv";
  const VERSION = 1;

  let dbPromise = null;
  const memory = new Map();
  // مفاتيح حساسة (بيانات صحية) — تبقى في IndexedDB فقط، لا تُنسخ إلى localStorage.
  const SENSITIVE_KEYS = new Set([
    "cyclecare_offline_daily_logs_v1",
    "cyclecare_chat_history_v1",
  ]);
  function isSensitiveKey(key) {
    if (SENSITIVE_KEYS.has(key)) return true;
    const k = String(key || "").toLowerCase();
    return k.includes("daily_log") || k.includes("offline") || k.includes("health");
  }
  // كتابات/حذوف حدثت قبل انتهاء التحميل: key -> string | null (null = حذف)
  const pendingOps = new Map();
  let hydrated = false;
  let hydratePromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    if (!("indexedDB" in window)) {
      dbPromise = Promise.resolve(null);
      return dbPromise;
    }
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function runTx(db, mode, fn) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, mode);
        fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  function readAllFromDb(db) {
    const out = new Map();
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly");
        const store = tx.objectStore(STORE);
        const req = store.getAllKeys();
        req.onsuccess = () => {
          const keys = req.result || [];
          if (!keys.length) { resolve(out); return; }
          let remaining = keys.length;
          const done = () => { if (--remaining <= 0) resolve(out); };
          keys.forEach((k) => {
            const r = store.get(k);
            r.onsuccess = () => {
              if (r.result != null) out.set(k, String(r.result));
              done();
            };
            r.onerror = done;
          });
        };
        req.onerror = () => resolve(out);
      } catch {
        resolve(out);
      }
    });
  }

  async function hydrate() {
    if (hydrated) return;
    const db = await openDb();
    const fromDb = db ? await readAllFromDb(db) : new Map();

    // مفاتيح موجودة في localStorage فقط (ترحيل تصاعدي إلى IndexedDB).
    const migrated = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || fromDb.has(k) || pendingOps.has(k)) continue;
        const v = localStorage.getItem(k);
        if (v != null) migrated.set(k, v);
      }
    } catch {
      /* ignore */
    }

    // IndexedDB هو المصدر الأساسي: يسبق localStorage ويُعكس إليه.
    fromDb.forEach((value, key) => {
      if (pendingOps.has(key)) return; // كُتب أحدث قيمة أثناء التحميل
      memory.set(key, value);
      if (!isSensitiveKey(key)) {
        try { localStorage.setItem(key, value); } catch { /* ignore */ }
      }
    });

    // تنظيف: إزالة أي بيانات صحية مُنسَخة مسبقًا في localStorage.
    try {
      const toRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && isSensitiveKey(k)) toRemove.push(k);
      }
      toRemove.forEach((k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } });
    } catch { /* ignore */ }

    migrated.forEach((value, key) => {
      if (memory.has(key)) return;
      memory.set(key, value);
    });

    hydrated = true;

    if (!db) {
      pendingOps.clear();
      return;
    }
    if (!migrated.size && !pendingOps.size) return;

    const toWrite = new Map(migrated);
    pendingOps.forEach((value, key) => toWrite.set(key, value));
    pendingOps.clear();
    await runTx(db, "readwrite", (store) => {
      toWrite.forEach((value, key) => {
        if (value == null) store.delete(key);
        else store.put(value, key);
      });
    });
  }

  async function writeToDb(key, value) {
    const db = await openDb();
    if (!db) return;
    await runTx(db, "readwrite", (store) => {
      if (value == null) store.delete(key);
      else store.put(value, key);
    });
  }

  const CycleCareStorage = {
    init() {
      if (!hydratePromise) {
        hydratePromise = hydrate().catch(() => { hydrated = true; });
      }
      return hydratePromise;
    },
    get(key) {
      if (memory.has(key)) return memory.get(key);
      try { return localStorage.getItem(key); } catch { return null; }
    },
    async set(key, value) {
      const raw = value == null ? null : String(value);
      memory.set(key, raw);
      if (!isSensitiveKey(key)) {
        try { localStorage.setItem(key, raw); } catch { /* ignore */ }
      }
      if (!hydrated) {
        pendingOps.set(key, raw); // يُطبَّق مع نهاية التحميل
        return;
      }
      await writeToDb(key, raw);
    },
    async remove(key) {
      memory.delete(key);
      if (!isSensitiveKey(key)) {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
      }
      if (!hydrated) {
        pendingOps.set(key, null);
        return;
      }
      await writeToDb(key, null);
    },
    async getJson(key, fallback) {
      const raw = this.get(key);
      if (raw == null) return fallback;
      try { return JSON.parse(raw); } catch { return fallback; }
    },
    async setJson(key, value) {
      await this.set(key, JSON.stringify(value));
    },
    isReady() {
      return hydrated;
    },
  };

  window.CycleCareStorage = CycleCareStorage;

  // تهيئة تلقائية (لا تمنع التحميل)؛ app.js ينتظرها قبل القراءة.
  CycleCareStorage.init();
})();
