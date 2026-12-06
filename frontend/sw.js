// Service worker — stale-while-revalidate for static assets (بند 31).
const CACHE = "cyclecare-v2";
const PRECACHE = ["/", "/index.html", "/style.css", "/i18n.js", "/storage.js", "/app.js", "/app.voice.js", "/manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // لا نخزن طلبات API (بيانات شخصية).
  if (url.pathname.startsWith("/v1/") || url.pathname.startsWith("/api/")) return;
  // التنقل: الشبكة أولًا حتى لا يُخدَم هيكل قديم بينما الملفات تغيّرت.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match(req).then((hit) => hit || caches.match("/index.html")))
    );
    return;
  }
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});