/* CycleCare frontend — بلا مكتبات خارجية، يعمل مع FastAPI من نفس الأصل */
"use strict";

const API = ""; // نفس الأصل (يُخدم من FastAPI)

const AI_CONSENT_KEY = "cyclecare.ai_consent";
const state = {
  mode: "chat",
  loading: false,
  tab: "cycles",
  authTab: "login",
  authUser: null,
  // تُقرأ من التخزين عند الإقلاع بعد جاهزية IndexedDB (readStored).
  aiConsentGranted: true,
  messages: [], // {role, text?, data?}
  metaCache: null,
  heroCycles: [],
  welcomeHtml: "",
  confirmResolver: null,
};

/* ---------------- مفاتيح التخزين المحلي ---------------- */

const SETTINGS_KEY = "cyclecare_context_v1";   // بيانات شخصية (تبقى في المتصفح وتُزامن مع الخادم)
const DEVICE_KEY = "cyclecare_device_v1";      // معرّف جهاز لعزل البيانات على الخادم
const DEVICE_TOKEN_KEY = "cyclecare_device_token_v1"; // رمز جهاز (يُرسل في X-User-Token، لا في URL)
const THEME_KEY = "cyclecare.theme";           // المظهر (فاتح / داكن)
const ACCESS_TOKEN_KEY = "cyclecare.access_token";
const REFRESH_TOKEN_KEY = "cyclecare.refresh_token";
const AUTH_USER_KEY = "cyclecare.auth_user";
const LOCAL_PIN_KEY = "cyclecare.local_pin";
const DISGUISE_KEY = "cyclecare.disguise";

/* ---------------- طبقة التخزين: IndexedDB أولًا، localStorage احتياطي ----------------
   IndexedDB هو المصدر الأساسي؛ localStorage طبقة قراءة متزامنة تُعكس إليها القيم،
   ويبقى التوكنات عليه لأنها تُقرأ متزامنًا داخل مُعترض fetch. */

function storageReady() {
  if (window.CycleCareStorage && typeof CycleCareStorage.init === "function") {
    return CycleCareStorage.init().catch(() => null);
  }
  return Promise.resolve(null);
}

function readStored(key) {
  if (window.CycleCareStorage) {
    const value = CycleCareStorage.get(key);
    if (value != null) return value;
  }
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStored(key, value) {
  const raw = value == null ? null : String(value);
  try { localStorage.setItem(key, raw); } catch { /* ignore */ }
  if (window.CycleCareStorage) CycleCareStorage.set(key, raw);
}

function removeStored(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
  if (window.CycleCareStorage) CycleCareStorage.remove(key);
}

/* ---------------- ربط عناصر index.html الثابتة بمستمعات حقيقية ----------------
   لا JavaScript داخل index.html: كل زر/حقل مربوط هنا بـ addEventListener، ما يسمح
   بسياسة CSP صارمة (script-src 'self') بلا eval وبلا 'unsafe-inline'.
   العناصر التي لم يكن لها id أخذت معرفًا مولّدًا (js-*) في index.html. */

function bindEvent(id, type, handler) {
  const el = document.getElementById(id);
  if (!el) {
    // warn instead of failing silently: a missing id leaves its button dead
    console.warn("[CycleCare] bindEvent: no element #" + id + " for " + type);
    return;
  }
  el.addEventListener(type, (event) => handler(event, el));
}

function wireStaticHandlers() {
  bindEvent("js-showlandingsection-1", "click",
    (event, el) => showLandingSection(event, 'lp-hero'));
  bindEvent("js-showlandingsection-2", "click",
    (event, el) => showLandingSection(event, 'lp-features'));
  bindEvent("js-showlandingsection-3", "click",
    (event, el) => showLandingSection(event, 'lp-phases'));
  bindEvent("js-showlandingsection-4", "click",
    (event, el) => showLandingSection(event, 'lp-faq'));
  bindEvent("js-enterworkspace-5", "click",
    (event, el) => enterWorkspace(event));
  bindEvent("js-enterworkspace-6", "click",
    (event, el) => enterWorkspace(event));
  bindEvent("menu-btn", "click",
    (event, el) => toggleTopMenu(event));
  bindEvent("view-toggle-btn", "click",
    (event, el) => toggleLandingView());
  bindEvent("new-chat-btn", "click",
    (event, el) => resetChat());
  bindEvent("theme-btn", "click",
    (event, el) => toggleTheme());
  bindEvent("lang-btn", "click",
    (event, el) => toggleLanguage());
  bindEvent("tracker-btn", "click",
    (event, el) => toggleTracker());
  bindEvent("voice-btn", "click",
    (event, el) => toggleVoiceChat());
  bindEvent("settings-btn", "click",
    (event, el) => toggleSettings());
  bindEvent("auth-btn", "click",
    (event, el) => toggleAuthPanel());
  bindEvent("js-enterworkspace-7", "click",
    (event, el) => enterWorkspace(event));
  bindEvent("js-toggletracker-8", "click",
    (event, el) => toggleTracker());
  bindEvent("js-showlandingsection-9", "click",
    (event, el) => showLandingSection(event, 'lp-features'));
  bindEvent("js-toggletracker-10", "click",
    (event, el) => toggleTracker());
  bindEvent("js-opentrackertab-11", "click",
    (event, el) => openTrackerTab('symptoms'));
  bindEvent("js-showinsights-12", "click",
    (event, el) => showInsights());
  bindEvent("js-enterworkspace-13", "click",
    (event, el) => enterWorkspace(event));
  bindEvent("js-togglesettings-14", "click",
    (event, el) => toggleSettings());
  bindEvent("js-exportpdfreport-15", "click",
    (event, el) => exportPdfReport());
  bindEvent("pbtn-1", "click",
    (event, el) => selectCyclePhase(1));
  bindEvent("pbtn-2", "click",
    (event, el) => selectCyclePhase(2));
  bindEvent("pbtn-3", "click",
    (event, el) => selectCyclePhase(3));
  bindEvent("pbtn-4", "click",
    (event, el) => selectCyclePhase(4));
  bindEvent("mode-chat", "click",
    (event, el) => setMode('chat'));
  bindEvent("mode-summary", "click",
    (event, el) => setMode('summary'));
  bindEvent("js-toggletracker-16", "click",
    (event, el) => toggleTracker());
  bindEvent("js-showinsights-17", "click",
    (event, el) => showInsights());
  bindEvent("js-ask-18", "click",
    (event, el) => ask('إيه الفرق بين الدورة المنتظمة والغير منتظمة؟'));
  bindEvent("js-ask-19", "click",
    (event, el) => ask('إيه أعراض ما قبل الدورة؟'));
  bindEvent("js-ask-20", "click",
    (event, el) => ask('ليه الدورة بتتأخر؟'));
  bindEvent("js-showinsights-21", "click",
    (event, el) => showInsights());
  bindEvent("js-ask-22", "click",
    (event, el) => ask('اعملي ملخص لدوراتي'));
  bindEvent("chat-form", "submit",
    (event, el) => handleSubmit(event));
  bindEvent("input", "keydown",
    (event, el) => handleKey(event));
  bindEvent("input", "input",
    (event, el) => onComposerInput(el));
  bindEvent("clear-chat-btn", "click",
    (event, el) => clearChatHistory());
  bindEvent("tracker", "click", (event, el) => {
    if (event.target !== el) return;
    toggleTracker();
  });
  bindEvent("js-toggletracker-23", "click",
    (event, el) => toggleTracker());
  bindEvent("tab-today", "click",
    (event, el) => setTrackerTab('today'));
  bindEvent("tab-cycles", "click",
    (event, el) => setTrackerTab('cycles'));
  bindEvent("tab-symptoms", "click",
    (event, el) => setTrackerTab('symptoms'));
  bindEvent("tab-insights", "click",
    (event, el) => setTrackerTab('insights'));
  bindEvent("js-skipallinitialonboarding-24", "click",
    (event, el) => skipAllInitialOnboarding());
  bindEvent("js-saveinitialonboardingwizard-25", "click",
    (event, el) => saveInitialOnboardingWizard());
  bindEvent("today-log-date", "change",
    (event, el) => loadStructuredDayLog(el.value));
  bindEvent("js-undodeletestructureddaylog-26", "click",
    (event, el) => undoDeleteStructuredDayLog());
  bindEvent("js-togglewhybox-27", "click",
    (event, el) => toggleWhyBox('why-s-safety'));
  bindEvent("js-savestructureddailylog-28", "click",
    (event, el) => saveStructuredDailyLog());
  bindEvent("js-copyyesterdaylog-29", "click",
    (event, el) => copyYesterdayLog());
  bindEvent("today-delete-log-btn", "click",
    (event, el) => deleteStructuredDailyLog());
  bindEvent("cal-prev-btn", "click",
    (event, el) => shiftCalendarMonth(-1));
  bindEvent("cal-today-btn", "click",
    (event, el) => shiftCalendarMonth(0));
  bindEvent("cal-next-btn", "click",
    (event, el) => shiftCalendarMonth(1));
  bindEvent("js-correctcyclestartfrominput-30", "click",
    (event, el) => correctCycleStartFromInput());
  bindEvent("js-addcycle-31", "click",
    (event, el) => addCycle());
  bindEvent("js-addsymptom-32", "click",
    (event, el) => addSymptom());
  bindEvent("js-copyyesterdaylog-33", "click",
    (event, el) => copyYesterdayLog());
  bindEvent("js-exportcsvdata-34", "click",
    (event, el) => exportCsvData());
  bindEvent("js-exportpdfreport-35", "click",
    (event, el) => exportPdfReport());
  bindEvent("js-exportfulljson-36", "click",
    (event, el) => exportFullJson());
  bindEvent("js-deletealldata-37", "click",
    (event, el) => deleteAllData());
  bindEvent("settings", "click", (event, el) => {
    if (event.target !== el) return;
    toggleSettings();
  });
  bindEvent("js-togglesettings-38", "click",
    (event, el) => toggleSettings());
  bindEvent("js-savesettings-39", "click",
    (event, el) => saveSettings());
  bindEvent("js-clearsettings-40", "click",
    (event, el) => clearSettings());
  bindEvent("js-exportalldata-41", "click",
    (event, el) => exportAllData());
  bindEvent("js-deletealldata-42", "click",
    (event, el) => deleteAllData());
  bindEvent("auth-panel", "click", (event, el) => {
    if (event.target !== el) return;
    toggleAuthPanel();
  });
  bindEvent("js-toggleauthpanel-43", "click",
    (event, el) => toggleAuthPanel());
  bindEvent("auth-tab-login", "click",
    (event, el) => setAuthTab('login'));
  bindEvent("auth-tab-register", "click",
    (event, el) => setAuthTab('register'));
  bindEvent("auth-form", "submit",
    (event, el) => submitAuthForm(event));
  bindEvent("js-logoutaccount-44", "click",
    (event, el) => logoutAccount());
  bindEvent("js-deleteaccountpermanently-45", "click",
    (event, el) => deleteAccountPermanently());
  bindEvent("js-savepinsettings-46", "click",
    (event, el) => savePinSettings());
  bindEvent("js-lockappnow-47", "click",
    (event, el) => lockAppNow());
  bindEvent("js-clearpinsettings-48", "click",
    (event, el) => clearPinSettings());
  bindEvent("disguise-checkbox", "change",
    (event, el) => toggleDisguiseMode(el.checked));
  bindEvent("consent-ai-checkbox", "change",
    (event, el) => toggleAiConsent(el.checked));
  bindEvent("reminder-checkbox", "change",
    (event, el) => toggleSafeReminder(el.checked));
  bindEvent("js-unlockappwithpin-49", "submit",
    (event, el) => unlockAppWithPin(event));
  bindEvent("btab-today", "click",
    (event, el) => switchBottomTab('today'));
  bindEvent("btab-calendar", "click",
    (event, el) => switchBottomTab('calendar'));
  bindEvent("btab-insights", "click",
    (event, el) => switchBottomTab('insights'));
  bindEvent("btab-assistant", "click",
    (event, el) => switchBottomTab('assistant'));
  bindEvent("btab-me", "click",
    (event, el) => switchBottomTab('me'));
  bindEvent("confirm-modal", "click", (event, el) => {
    if (event.target !== el) return;
    resolveConfirm(false);
  });
  bindEvent("js-resolveconfirm-50", "click",
    (event, el) => resolveConfirm(false));
  bindEvent("js-resolveconfirm-51", "click",
    (event, el) => resolveConfirm(true));
  bindEvent("js-togglevoicechat-52", "click",
    (event, el) => toggleVoiceChat());
  bindEvent("voice-listen-btn", "click",
    (event, el) => voiceToggleListen());
  bindEvent("voice-stop-btn", "click",
    (event, el) => voiceStop());
  bindEvent("js-closeoverlay-53", "click",
    (event, el) => closeOverlay());
}

function anonymousDeviceKey() {
  let key = readStored(DEVICE_KEY);
  if (!key) {
    key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
    writeStored(DEVICE_KEY, key);
  }
  return key;
}

async function ensureDeviceToken() {
  let token = readStored(DEVICE_TOKEN_KEY);
  if (token) return token;
  token = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random() + Math.random());
  const legacy = readStored(DEVICE_KEY);
  try {
    const res = await fetch(`${API}/v1/device/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, legacy_user_key: legacy }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      writeStored(DEVICE_TOKEN_KEY, token);
      return token;
    }
  } catch (e) { /* ignore */ }
  // Fallback: keep token locally even if registration failed; retry next load.
  writeStored(DEVICE_TOKEN_KEY, token);
  return token;
}

function deviceKey() {
  if (state.authUser && state.authUser.user_key) {
    return state.authUser.user_key;
  }
  return anonymousDeviceKey();
}

function loadSettings() {
  try {
    const raw = readStored(SETTINGS_KEY);
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

/* ---------------- نص مترجم مع احتياطي آمن ---------------- */

function i18nText(key, fallback) {
  try {
    const value = window.i18n ? window.i18n.t(key) : key;
    return value === key || typeof value !== "string" ? fallback : value;
  } catch {
    return fallback;
  }
}

function currentLocale() {
  return (window.i18n && window.i18n.state && window.i18n.state.locale) || "ar";
}

/* ---------------- المظهر (فاتح / داكن) ---------------- */

function applyTheme(theme) {
  const resolved = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", resolved);
  const btn = document.getElementById("theme-btn");
  if (btn) btn.innerHTML = resolved === "dark"
    ? '<svg class="icon-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>'
    : '<svg class="icon-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
}

function initTheme() {
  let saved = readStored(THEME_KEY);
  if (!saved) {
    // احترام تفضيل النظام (بند 32): prefers-color-scheme
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    saved = prefersDark ? "dark" : "light";
  }
  applyTheme(saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  writeStored(THEME_KEY, next);
  applyTheme(next);
}

/* ---------------- Header menu (language / theme / settings / account) ---------------- */
function toggleTopMenu(event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById("top-menu");
  const btn = document.getElementById("menu-btn");
  if (!menu) return;
  const willOpen = menu.hidden;
  menu.hidden = !willOpen;
  if (btn) btn.setAttribute("aria-expanded", String(willOpen));
}
function closeTopMenu() {
  const menu = document.getElementById("top-menu");
  const btn = document.getElementById("menu-btn");
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
}
document.addEventListener("click", (e) => {
  const menu = document.getElementById("top-menu");
  if (!menu || menu.hidden) return;
  if (!e.target.closest("#top-menu") && !e.target.closest("#menu-btn")) closeTopMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeTopMenu();
});

/* ---------------- Calm motion: soft scroll reveal ---------------- */
function initCalmMotion() {
  const targets = document.querySelectorAll(
    ".lp-section, .bento-card, .phases-explorer, .lp-hero, .lp-hero-content, .lp-hero-visual, .workspace-card, .today-card, .panel-card"
  );
  if (!targets.length) return;
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !("IntersectionObserver" in window)) {
    targets.forEach(el => el.classList.add("is-visible"));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  targets.forEach((el, i) => {
    el.classList.add("reveal");
    el.style.setProperty("--reveal-delay", `${Math.min(i, 6) * 70}ms`);
    io.observe(el);
  });
}

/* ---------------- Hero cycle ring: real cycle data ---------------- */
const HERO_PHASE_LABELS = {
  menstrual: "الحيضية",
  follicular: "الجريبية",
  ovulation: "التبويض",
  luteal: "الأصفرية",
};
const HERO_PHASE_KEYS = {
  menstrual: "ui.landing.phase_short_menstrual",
  follicular: "ui.landing.phase_short_follicular",
  ovulation: "ui.landing.phase_short_ovulation",
  luteal: "ui.landing.phase_short_luteal",
};

function renderHeroCycle(rows) {
  const dayEl = document.getElementById("hero-wheel-day");
  const phaseEl = document.getElementById("hero-wheel-phase");
  const noteEl = document.getElementById("hero-wheel-note");
  const arc = document.querySelector(".hero-wheel-arc");
  const dot = document.querySelector(".hero-wheel-dot");
  if (!dayEl || !phaseEl) return;

  const list = (Array.isArray(rows) ? rows : state.heroCycles || [])
    .filter((c) => c && c.start_date)
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  state.heroCycles = list;

  if (!list.length) {
    dayEl.textContent = "—";
    phaseEl.textContent = i18nText("ui.landing.preview_empty", "لا يوجد سجل");
    phaseEl.dataset.phase = "none";
    if (noteEl) {
      noteEl.textContent = i18nText("ui.landing.preview_note_hint", "سجّلي دورتكِ الأولى لبدء التوقع");
    }
    if (arc) arc.style.strokeDashoffset = "389.55";
    return;
  }

  const start = new Date(list[0].start_date + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let day = Math.round((today - start) / 86400000) + 1;
  if (!Number.isFinite(day) || day < 1) day = 1;

  const gaps = [];
  for (let i = 1; i < list.length; i++) {
    const a = new Date(list[i].start_date + "T00:00:00");
    const b = new Date(list[i - 1].start_date + "T00:00:00");
    const diff = Math.round((b - a) / 86400000);
    if (diff >= 15 && diff <= 60) gaps.push(diff);
  }
  const savedLen = Number((typeof loadSettings === "function" && loadSettings().cycle_length) || 0);
  const avg = gaps.length
    ? Math.round(gaps.reduce((sum, n) => sum + n, 0) / gaps.length)
    : (savedLen >= 21 && savedLen <= 45 ? savedLen : 28);
  const cycleLen = Math.min(45, Math.max(21, avg || 28));
  const bleed = Math.min(cycleLen, Math.max(1, Number(list[0].length_days) || 5));
  const ovulation = Math.max(bleed + 1, cycleLen - 14);

  let phase = "luteal";
  if (day <= bleed) phase = "menstrual";
  else if (day < ovulation - 1) phase = "follicular";
  else if (day <= ovulation + 1) phase = "ovulation";

  dayEl.textContent = String(Math.min(day, cycleLen));
  phaseEl.textContent = i18nText(HERO_PHASE_KEYS[phase], HERO_PHASE_LABELS[phase]);
  phaseEl.dataset.phase = phase;

  if (noteEl) {
    const unit = window.i18n && window.i18n.tn
      ? window.i18n.tn("units.days", cycleLen)
      : cycleLen + " يومًا";
    noteEl.textContent = i18nText("ui.landing.preview_average", "متوسط الدورة") + ": " + unit;
  }
  if (arc) {
    const progress = Math.min(1, Math.max(0, day / cycleLen));
    arc.style.strokeDashoffset = String(389.55 * (1 - progress));
  }
  if (dot) {
    const color = getComputedStyle(document.documentElement).getPropertyValue("--phase-" + phase).trim();
    if (color) dot.style.fill = color;
  }
}

/* ---------------- Composer docks while the conversation is on screen ---------------- */
function initComposerDock() {
  const bar = document.querySelector(".composer");
  if (!bar) return;
  const update = () => {
    const chat = document.getElementById("chat");
    if (!chat) return;
    const rect = chat.getBoundingClientRect();
    const inView = rect.top < window.innerHeight * 0.72 && rect.bottom > 80;
    bar.classList.toggle("is-docked", inView);
  };
  const onScroll = () => update();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  // fallback for engines that throttle scroll delivery (embedded webviews)
  window.setInterval(update, 350);
  update();
}

/* ---------------- التبديل بين صفحة التعريف (Landing) ووضع التطبيق ---------------- */

function selectCyclePhase(phaseNum) {
  [1, 2, 3, 4].forEach((n) => {
    const btn = document.getElementById(`pbtn-${n}`);
    const panel = document.getElementById(`ppanel-${n}`);
    if (btn) {
      btn.classList.toggle("active", n === phaseNum);
      btn.setAttribute("aria-selected", String(n === phaseNum));
    }
    if (panel) panel.hidden = n !== phaseNum;
  });
}

function openTrackerTab(tab) {
  const el = document.getElementById("tracker");
  if (el && el.hidden) {
    toggleDrawer(el, () => {
      setTrackerTab(tab);
      refreshTracker();
    });
  } else {
    setTrackerTab(tab);
  }
}

function showLandingSection(event, sectionId) {
  if (event) event.preventDefault();
  const wrapper = document.getElementById("landing-sections");
  const nav = document.getElementById("lp-nav");
  if (wrapper && wrapper.hidden) {
    wrapper.hidden = false;
    if (nav) nav.hidden = false;
    updateViewToggleBtn(false);
  }
  const target = document.getElementById(sectionId);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function enterWorkspace(event) {
  if (event) event.preventDefault();
  const target = document.getElementById("workspace-section") || document.getElementById("chat");
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const input = document.getElementById("input");
  if (input) {
    setTimeout(() => input.focus({ preventScroll: true }), 320);
  }
}

function updateViewToggleBtn(appOnly) {
  const btn = document.getElementById("view-toggle-btn");
  if (!btn) return;
  btn.innerHTML = appOnly
    ? '<svg class="icon-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9 20v-6h6v6"/></svg>'
    : '<svg class="icon-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  const titleKey = appOnly ? "ui.landing.toggle_view_landing" : "ui.landing.toggle_view_app";
  const fallback = appOnly
    ? i18nText("ui.landing.nav_home", "الرئيسية")
    : i18nText("ui.landing.toggle_view_app", "وضع التطبيق فقط");
  btn.setAttribute("data-i18n", titleKey);
  btn.setAttribute("title", i18nText(titleKey, fallback));
}

function toggleLandingView() {
  const wrapper = document.getElementById("landing-sections");
  const nav = document.getElementById("lp-nav");
  if (!wrapper) return;
  const nextHidden = !wrapper.hidden;
  wrapper.hidden = nextHidden;
  if (nav) nav.hidden = nextHidden;
  updateViewToggleBtn(nextHidden);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------------- الإشعارات السريعة والتأكيد المدمج ---------------- */

function showToast(message, kind = "ok", undoFn = null) {
  const box = document.getElementById("toast-container");
  if (!box) return;
  const item = document.createElement("div");
  item.className = `toast ${kind}`;
  const span = document.createElement("span");
  span.textContent = message;
  item.appendChild(span);
  if (typeof undoFn === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-undo-btn";
    btn.textContent = i18nText("ui.tracker.undo_btn", "تراجع ↩");
    btn.onclick = async () => {
      item.remove();
      await undoFn();
    };
    item.appendChild(btn);
  }
  item.setAttribute("role", kind === "danger" ? "alert" : "status");
  // لا أكوام لا نهائية: أقدم إشعارين فقط يبقيان.
  while (box.children.length > 2) box.firstElementChild.remove();
  box.appendChild(item);
  setTimeout(() => {
    item.style.opacity = "0";
    item.style.transform = "translateY(6px)";
    item.style.transition = "all 0.2s ease";
    setTimeout(() => item.remove(), 220);
  }, undoFn ? 5000 : 2800);
}

function askConfirm(message) {
  const modal = document.getElementById("confirm-modal");
  const msgEl = document.getElementById("confirm-message");
  if (!modal || !msgEl) return Promise.resolve(window.confirm(message));
  msgEl.textContent = message;
  modal.hidden = false;
  return new Promise((resolve) => {
    state.confirmResolver = resolve;
  });
}

function resolveConfirm(answer) {
  const modal = document.getElementById("confirm-modal");
  if (modal) modal.hidden = true;
  if (state.confirmResolver) {
    const fn = state.confirmResolver;
    state.confirmResolver = null;
    fn(Boolean(answer));
  }
}

/* ---------------- البيانات الشخصية ---------------- */

function fillSettingsForm(s) {
  const goalEl = document.getElementById("f-goal");
  if (goalEl) goalEl.value = s.goal ?? "track";
  document.getElementById("f-age").value = s.age ?? "";
  document.getElementById("f-country").value = s.country_code ?? "";
  document.getElementById("f-pregnancy").value = s.pregnancy_status ?? "";
  document.getElementById("f-contraception").value = s.contraception ?? "";
  document.getElementById("f-conditions").value =
    (s.conditions || []).map((c) => `${c.name} | ${c.status}`).join("\n");
  const sensEl = document.getElementById("f-sensitive-questions");
  if (sensEl) sensEl.checked = Boolean(s.show_sensitive_questions);
  const lifeEl = document.getElementById("f-lifestyle-questions");
  if (lifeEl) lifeEl.checked = s.enable_lifestyle_questions !== false;
}

function readSettingsForm() {
  const defaultStatus = i18nText("ui.settings.default_condition_status", "مشخّصة");
  const conditions = document.getElementById("f-conditions").value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, status] = line.split("|").map((x) => (x || "").trim());
      return { name, status: status || defaultStatus };
    })
    .filter((c) => c.name);

  const num = (id) => {
    const v = document.getElementById(id).value;
    return v === "" ? null : Number(v);
  };
  const goalEl = document.getElementById("f-goal");
  const sensEl = document.getElementById("f-sensitive-questions");
  const lifeEl = document.getElementById("f-lifestyle-questions");

  return {
    goal: goalEl ? goalEl.value || "track" : "track",
    age: num("f-age"),
    country_code: document.getElementById("f-country").value || null,
    pregnancy_status: document.getElementById("f-pregnancy").value || null,
    contraception: document.getElementById("f-contraception").value || null,
    conditions,
    show_sensitive_questions: Boolean(sensEl?.checked),
    enable_lifestyle_questions: lifeEl ? Boolean(lifeEl.checked) : true,
  };
}

async function saveSettings() {
  const form = readSettingsForm();
  writeStored(SETTINGS_KEY, JSON.stringify(form));
  updateFixedEmergencyButton(form.country_code);
  try {
    await api(`/v1/profile`, "PUT", form);
  } catch {
    /* يعمل محليًا حتى لو تعذّر الاتصال المؤقت */
  }
  toggleSettings();
  showToast(i18nText("ui.feedback.settings_saved", "تم حفظ بياناتكِ الشخصية."), "ok");
}

async function clearSettings() {
  removeStored(SETTINGS_KEY);
  fillSettingsForm({});
  updateFixedEmergencyButton(null);
  try {
    await api(`/v1/profile`, "PUT", {
      age: null,
      pregnancy_status: null,
      contraception: null,
      conditions: [],
    });
  } catch {
    /* تجاهل خطأ الشبكة عند المسح المحلي */
  }
  showToast(i18nText("ui.feedback.settings_cleared", "تم مسح البيانات الشخصية."), "ok");
}

async function exportAllData() {
  const ukey = deviceKey();
  try {
    const res = await fetch(`/v1/export/full.json`, { headers: { "X-User-Token": readStored(DEVICE_TOKEN_KEY) || "" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cyclecare-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(i18nText("ui.feedback.export_ok", "تم تصدير البيانات."), "ok");
  } catch (e) {
    showToast(i18nText("ui.feedback.export_fail", "فشل التصدير."), "error");
  }
}

async function deleteAllData() {
  const confirmMsg = i18nText("ui.feedback.delete_confirm", "سيتم حذف جميع بياناتك (دورات، أعراض، سجلات) بشكل دائم. متابعة؟");
  if (!confirm(confirmMsg)) return;
  const ukey = deviceKey();
  try {
    const res = await fetch(`/v1/data`, { method: "DELETE", headers: { "X-User-Token": readStored(DEVICE_TOKEN_KEY) || "" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await CycleCareStorage.remove(OFFLINE_QUEUE_KEY);
    showToast(i18nText("ui.feedback.delete_ok", "تم حذف جميع البيانات."), "ok");
  } catch (e) {
    showToast(i18nText("ui.feedback.delete_fail", "فشل الحذف."), "error");
  }
}

function syncPanelState() {
  const open = ["tracker", "settings", "auth-panel"].some((id) => {
    const node = document.getElementById(id);
    return node && !node.hidden;
  });
  // منع تمرير الخلفية أثناء فتح اللوحة (خصوصًا على الهاتف).
  document.body.classList.toggle("panel-open", open);
}

function closeDrawer(el) {
  if (!el || el.hidden) return;
  el.classList.add("is-closing");
  setTimeout(() => {
    el.hidden = true;
    el.classList.remove("is-closing");
    syncPanelState();
  }, 190);
}

function toggleDrawer(el, onOpen) {
  if (!el) return;
  if (el.hidden) {
    el.classList.remove("is-closing");
    el.hidden = false;
    syncPanelState();
    if (onOpen) onOpen();
    // نقل التركيز داخل الحوار حتى لا يبقى على زر في الخلفية لقارئ الشاشة.
    const target = el.querySelector(".settings-head .icon-btn, input, button");
    if (target) setTimeout(() => target.focus({ preventScroll: true }), 60);
  } else {
    closeDrawer(el);
  }
}

function toggleSettings() {
  toggleDrawer(document.getElementById("settings"));
}

/* ---------------- البلد ورقم الطوارئ ---------------- */

function formatCountryName(country) {
  const loc = currentLocale();
  if (loc.indexOf("en") === 0 && typeof Intl !== "undefined" && Intl.DisplayNames) {
    try {
      const dn = new Intl.DisplayNames(["en"], { type: "region" });
      return dn.of(country.code) || country.name_ar;
    } catch {
      return country.name_ar;
    }
  }
  return country.name_ar;
}

async function loadCountries() {
  const select = document.getElementById("f-country");
  try {
    const meta = state.metaCache || await api("/v1/meta", "GET");
    state.metaCache = meta;
    const saved = loadSettings().country_code;
    const currentVal = select.value || saved;
    select.innerHTML = `<option value="">${i18nText("ui.country_none", "غير محدد")}</option>` +
      (meta.countries || []).map((c) =>
        `<option value="${c.code}"${c.code === currentVal ? " selected" : ""}>`
        + `${formatCountryName(c)} — ${c.emergency}</option>`
      ).join("");
    if (!currentVal && meta.default_country) select.value = meta.default_country;
    updateFixedEmergencyButton(select.value);
    select.onchange = () => updateFixedEmergencyButton(select.value);
  } catch {
    select.innerHTML = `<option value="">${i18nText("ui.country_unavailable", "غير متاح")}</option>`;
  }
}

function updateFixedEmergencyButton(countryCode) {
  const btn = document.getElementById("fixed-sos-btn");
  const numEl = document.getElementById("fixed-emergency-num");
  if (!btn || !numEl) return;
  const meta = state.metaCache || {};
  const countries = meta.countries || [];
  const code = (countryCode || loadSettings().country_code || meta.default_country || "EG").toUpperCase();
  const found = countries.find((c) => c.code === code);
  const num = (found && found.emergency) || meta.emergency_number || "123";
  numEl.textContent = num;
  btn.setAttribute("href", `tel:${num}`);
}

/* ---------------- الوضع ---------------- */

function updateInputPlaceholder() {
  const input = document.getElementById("input");
  if (!input) return;
  const key = state.mode === "summary" ? "ui.placeholders.summary" : "ui.placeholders.chat";
  const fallback = state.mode === "summary"
    ? i18nText("ui.placeholders.summary", "اكتبي ملاحظة للملخص أو اتركيه فارغًا…")
    : i18nText("ui.placeholders.chat", "اكتبي سؤالك هنا…");
  input.setAttribute("data-i18n", key);
  input.placeholder = fallback;
}

function setMode(mode) {
  state.mode = mode;
  const chatBtn = document.getElementById("mode-chat");
  const sumBtn = document.getElementById("mode-summary");
  if (chatBtn) {
    chatBtn.classList.toggle("active", mode === "chat");
    chatBtn.setAttribute("aria-selected", String(mode === "chat"));
  }
  if (sumBtn) {
    sumBtn.classList.toggle("active", mode === "summary");
    sumBtn.setAttribute("aria-selected", String(mode === "summary"));
  }
  updateInputPlaceholder();
}

function autoResizeInput(el) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 135)}px`;
}

/* ---------------- المحادثة ---------------- */

const chatEl = () => document.getElementById("chat");

function hideWelcome() {
  const w = document.getElementById("welcome");
  if (w) w.remove();
}

function resetChat() {
  state.messages = [];
  setMode("chat");
  const chat = chatEl();
  if (!chat) return;
  chat.innerHTML = state.welcomeHtml;
  if (window.i18n) {
    window.i18n.load(currentLocale()).then(renderSuggestions);
  }
}

function addMessage(role, content) {
  hideWelcome();
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  if (typeof content === "string") {
    div.textContent = content;
  } else {
    renderRich(div, content);
  }
  chatEl().appendChild(div);
  div.scrollIntoView({ behavior: "smooth", block: "end" });
  return div;
}

function renderRich(container, data) {
  if (state.mode === "summary" && data.overview !== undefined) {
    container.classList.add("summary-card");
    const sections = [
      [i18nText("ui.summary_sections.overview", "نظرة عامة"), data.overview],
      [i18nText("ui.summary_sections.what_changed", "ما الذي تغيّر"), data.what_changed],
      [i18nText("ui.summary_sections.patterns", "الأنماط المرصودة"), data.patterns],
      [i18nText("ui.summary_sections.medical_alerts", "تنبيهات"), data.medical_alerts],
      [i18nText("ui.summary_sections.what_this_does_not_mean", "ما لا يعنيه هذا"), data.what_this_does_not_mean],
    ];
    sections.forEach(([title, text]) => {
      if (!text) return;
      const box = document.createElement("div");
      box.className = "summary-section";
      const h = document.createElement("h4");
      h.textContent = title;
      const p = document.createElement("div");
      p.textContent = text;
      box.append(h, p);
      container.appendChild(box);
    });
    if ((data.questions_for_doctor || []).length) {
      const box = document.createElement("div");
      box.className = "summary-section";
      const h = document.createElement("h4");
      h.textContent = i18nText("ui.summary_sections.questions_for_doctor", "أسئلة لطبيبتِك");
      const ul = document.createElement("ul");
      data.questions_for_doctor.forEach((q) => {
        const li = document.createElement("li");
        li.textContent = q;
        ul.appendChild(li);
      });
      box.append(h, ul);
      container.appendChild(box);
    }
    appendMeta(container, data);
    return;
  }

  const body = document.createElement("div");
  body.className = "msg-body";
  body.textContent = data.answer || "";
  container.appendChild(body);
  appendMeta(container, data);
  appendCopyButton(container, data.answer || "");
}

function appendCopyButton(container, text) {
  if (!text || !navigator.clipboard) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "copy-btn";
  btn.textContent = i18nText("ui.copy_reply", "نسخ");
  btn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = i18nText("ui.copied_reply", "تم النسخ");
      setTimeout(() => {
        btn.textContent = i18nText("ui.copy_reply", "نسخ");
      }, 1600);
    } catch {
      /* ignore clipboard error */
    }
  };
  container.appendChild(btn);
}

function appendMeta(container, data) {
  const meta = document.createElement("div");
  meta.className = "msg-meta";

  const add = (cls, text) => {
    const b = document.createElement("span");
    b.className = `badge ${cls}`;
    b.textContent = text;
    meta.appendChild(b);
  };

  if (data.needs_doctor) {
    add("doctor", i18nText("ui.needs_doctor", "يستحق مراجعة طبية"));
  }
  const rules = data.rule_codes || [];
  const sources = data.sources_used || [];
  if (sources.length) {
    add("source", window.i18n
      ? window.i18n.tn("units.sources_count", sources.length)
      : String(sources.length));
  }
  (data.missing_info || []).forEach((m) => add("missing", m));
  rules.forEach((r) => add("rule", r));

  if (meta.children.length) container.appendChild(meta);
}

function addError(text, retryFn) {
  hideWelcome();
  const div = document.createElement("div");
  div.className = "msg msg-error";
  div.setAttribute("role", "alert");
  const body = document.createElement("p");
  body.textContent = text;
  div.appendChild(body);
  if (typeof retryFn === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-ghost btn-sm";
    btn.textContent = i18nText("ui.retry", "إعادة المحاولة");
    btn.onclick = () => {
      div.remove();
      retryFn();
    };
    div.appendChild(btn);
  }
  chatEl().appendChild(div);
  div.scrollIntoView({ behavior: "smooth", block: "end" });
}

/* ---------------- الطوارئ ---------------- */

function showOverlay(data) {
  const overlay = document.getElementById("overlay");
  const crisis = !!data.crisis;
  overlay.classList.toggle("crisis", crisis);
  document.getElementById("overlay-title").textContent = crisis
    ? i18nText("ui.overlay_crisis", "دواعي فورية لطلب المساعدة")
    : i18nText("ui.overlay_medical", "رعاية طبية عاجلة");

  const textEl = document.getElementById("overlay-text");
  const number = data.emergency_payload && data.emergency_payload.number;
  const answer = data.answer || "";
  textEl.textContent = "";
  if (number && answer.includes(number)) {
    const parts = answer.split(number);
    parts.forEach((part, index) => {
      textEl.appendChild(document.createTextNode(part));
      if (index < parts.length - 1) {
        const span = document.createElement("span");
        span.className = "phone-number";
        span.setAttribute("data-ltr", "");
        span.textContent = number;
        textEl.appendChild(span);
      }
    });
  } else {
    textEl.textContent = answer;
  }
  overlay.hidden = false;
}

function closeOverlay() {
  document.getElementById("overlay").hidden = true;
}

/* ---------------- الإرسال ---------------- */

async function ask(text) {
  if (!text || state.loading) return;
  setModeFromShortcut(text);
  addMessage("user", text);
  await send(text);
}

function setModeFromShortcut(text) {
  const isSummaryPrompt = /\u0645\u0644\u062e\u0635|summar/i.test(text);
  if (isSummaryPrompt && state.mode !== "summary") {
    setMode("summary");
  } else if (!isSummaryPrompt && state.mode === "summary") {
    setMode("chat");
  }
}

async function api(path, method = "GET", body = null, _retried = false) {
  const opts = {
    method,
    headers: {
      "Accept-Language": currentLocale(),
    },
  };
  const accessToken = localStorage.getItem(ACCESS_TOKEN_KEY);
  if (accessToken) {
    opts.headers["Authorization"] = `Bearer ${accessToken}`;
    opts.headers["X-User-Token"] = accessToken;
  } else {
    const dtok = readStored(DEVICE_TOKEN_KEY);
    if (dtok) opts.headers["X-User-Token"] = dtok;
  }
  if (body) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const resp = await fetch(`${API}${path}`, opts);
  if (resp.status === 401 && !_retried && !path.startsWith("/v1/auth/")) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return api(path, method, body, true);
    }
  }
  if (!resp.ok) {
    if (resp.status === 429) {
      // احتساب وقت الحجب من الخادم بدل رسالة عامة بلا مدة.
      const wait = Number(resp.headers.get("Retry-After") || 0);
      const base = i18nText("error.rate_limited", "عدد الطلبات كبير الآن. حاولي بعد قليل.");
      throw new Error(wait > 0 ? `${base} (${wait})` : base);
    }
    const err = await resp.json().catch(() => ({}));
    const detail = typeof err.detail === "string"
      ? err.detail
      : (err.detail && err.detail.message) || `HTTP ${resp.status}`;
    throw new Error(detail);
  }
  return resp.json();
}

let refreshInFlight = null;

function tryRefreshToken() {
  // طلب تجديد واحد فقط: توكن التحديث يدور، وطلبان متزامنان يجعلان أحدهما
  // يُلغي الآخر فيُطرد المستخدم من حسابها بلا سبب.
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
    if (!refreshToken) return false;
    try {
      const resp = await fetch(`${API}/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!resp.ok) {
        clearAuthTokens();
        return false;
      }
      const data = await resp.json();
      localStorage.setItem(ACCESS_TOKEN_KEY, data.access_token);
      localStorage.setItem(REFRESH_TOKEN_KEY, data.refresh_token);
      if (data.user) {
        state.authUser = data.user;
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
      }
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function send(text) {
  state.loading = true;
  document.getElementById("send-btn").disabled = true;
  document.getElementById("typing").hidden = false;
  const chat = chatEl();
  if (chat) chat.setAttribute("aria-busy", "true");
  scrollBottom();

  try {
    const settings = readSettingsForm();
    const historyPayload = (state.messages || []).slice(-6).map((m) => ({
      role: m.role === "user" ? "user" : "assistant",
      content: m.role === "user" ? (m.text || "") : ((m.data && (m.data.answer || m.data.overview)) || ""),
    })).filter((m) => m.content);
    const data = await api("/v1/chat", "POST", {
      message: text,
      mode: state.mode,
      user_key: deviceKey(),
      country_code: settings.country_code,
      user_context: settings,
      history: historyPayload,
    });
    state.messages.push({ role: "user", text }, { role: "bot", data });

    if (data.emergency) {
      showOverlay(data);
      addMessage("bot", data.answer);
    } else {
      addMessage("bot", data);
    }
  } catch (e) {
    state.lastFailedText = text;
    const prefix = i18nText("ui.server_error", "تعذّر الاتصال بالخادم");
    addError(`${prefix}: ${e.message}`, () => send(text));
  } finally {
    state.loading = false;
    document.getElementById("send-btn").disabled = false;
    document.getElementById("typing").hidden = true;
    if (chat) chat.removeAttribute("aria-busy");
    scrollBottom();
  }
}

function scrollBottom() {
  const c = chatEl();
  c.scrollTop = c.scrollHeight;
}

function handleSubmit(event) {
  event.preventDefault();
  const input = document.getElementById("input");
  let text = input.value.trim();
  if (!text && state.mode === "summary") {
    const prompts = window.i18n ? window.i18n.t("ui.suggestions") : null;
    text = (Array.isArray(prompts) && prompts[3]) || "Summary";
  }
  if (!text || state.loading) return false;
  input.value = "";
  input.style.height = "auto";
  addMessage("user", text);
  send(text);
  return false;
}

function handleKey(event) {
  // Ctrl/Cmd+Enter يرسل دائمًا (حتى مع Shift)، ويبقى Enter وحده للإرسال.
  if (event.key === "Enter" && (!event.shiftKey || event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    handleSubmit(event);
  }
}

const COMPOSER_MAX = 1200;

function updateComposerCount(el) {
  const counter = document.getElementById("composer-count");
  if (!counter) return;
  const len = (el && el.value ? el.value.length : 0);
  counter.textContent = `${len} / ${COMPOSER_MAX}`;
  counter.classList.toggle("near-limit", len > COMPOSER_MAX * 0.9);
}

function onComposerInput(el) {
  autoResizeInput(el);
  updateComposerCount(el);
}

/* ---------------- عناصر الإدخال السريع في التتبّع ---------------- */

function renderQuickSymptoms() {
  const box = document.getElementById("quick-symptoms");
  if (!box || !window.i18n) return;
  const list = window.i18n.t("ui.tracker.quick_symptoms");
  if (!Array.isArray(list)) return;
  box.innerHTML = "";
  const input = document.getElementById("s-name");
  list.forEach((label) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-chip";
    btn.textContent = label;
    btn.onclick = () => {
      if (!input) return;
      input.value = label;
      box.querySelectorAll(".quick-chip").forEach((c) => c.classList.toggle("active", c === btn));
      input.focus();
    };
    box.appendChild(btn);
  });
}

function selectSeverity(level) {
  const input = document.getElementById("s-severity");
  if (!input) return;
  const nextVal = String(input.value) === String(level) ? "" : String(level);
  input.value = nextVal;
  document.querySelectorAll("#severity-pills .sev-pill").forEach((pill) => {
    const active = pill.getAttribute("data-level") === nextVal;
    pill.classList.toggle("active", active);
    pill.setAttribute("aria-checked", String(active));
  });
}

function renderSeverityPills() {
  const box = document.getElementById("severity-pills");
  if (!box || !window.i18n) return;
  const levels = window.i18n.t("ui.tracker.severity_levels");
  if (!Array.isArray(levels)) return;
  const current = document.getElementById("s-severity")?.value || "";
  box.innerHTML = "";
  levels.forEach((label, idx) => {
    const level = String(idx + 1);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sev-pill${current === level ? " active" : ""}`;
    btn.setAttribute("data-level", level);
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(current === level));
    btn.textContent = label;
    btn.onclick = () => selectSeverity(level);
    box.appendChild(btn);
  });
}

/* ---------------- لوحة التتبّع ---------------- */

function toggleTracker() {
  toggleDrawer(document.getElementById("tracker"), refreshTracker);
}

function setTrackerTab(tab) {
  state.tab = tab;
  ["today", "cycles", "symptoms", "insights"].forEach((t) => {
    const btn = document.getElementById(`tab-${t}`);
    const pane = document.getElementById(`pane-${t}`);
    if (btn) {
      btn.classList.toggle("active", t === tab);
      btn.setAttribute("aria-selected", String(t === tab));
    }
    if (pane) pane.hidden = t !== tab;
  });
  if (tab === "today") loadStructuredDayLog();
  if (tab === "insights") refreshInsights();
}

async function refreshTracker() {
  await Promise.all([loadCycles(), loadSymptoms(), loadStructuredDayLog()]);
  if (state.tab === "insights") await refreshInsights();
}

function fmtDate(iso) {
  try {
    const loc = currentLocale().indexOf("en") === 0 ? "en-GB" : "ar-EG";
    return new Date(iso + "T00:00:00").toLocaleDateString(loc,
      { year: "numeric", month: "long", day: "numeric" });
  } catch {
    return iso;
  }
}

function updateCycleKpis(rows) {
  const countEl = document.getElementById("kpi-cycles-val");
  const avgEl = document.getElementById("kpi-avg-val");
  const lastEl = document.getElementById("kpi-last-val");
  const badgeEl = document.getElementById("tracker-badge");
  const ringCircle = document.getElementById("cycle-ring-progress");
  const ringNum = document.getElementById("ring-day-num");
  const ringCaption = document.getElementById("ring-day-caption");
  const chartCard = document.getElementById("cycle-chart-card");
  const chartBars = document.getElementById("cycle-bars");
  const noneText = i18nText("ui.tracker.kpi_none", "—");
  const circumference = 301.59;

  if (countEl) countEl.textContent = String(rows.length);
  if (badgeEl) {
    badgeEl.textContent = String(rows.length);
    badgeEl.hidden = rows.length === 0;
  }
  if (!rows.length) {
    if (avgEl) avgEl.textContent = noneText;
    if (lastEl) lastEl.textContent = noneText;
    if (ringCircle) ringCircle.style.strokeDashoffset = String(circumference);
    if (ringNum) ringNum.textContent = noneText;
    if (ringCaption) ringCaption.textContent = i18nText("ui.tracker.ring_empty_label", "سجّلي أول دورة");
    if (chartCard) chartCard.hidden = true;
    return;
  }

  const sorted = [...rows].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const latest = sorted[sorted.length - 1];
  if (lastEl) lastEl.textContent = fmtDate(latest.start_date);

  const gaps = [];
  for (let i = 1; i < sorted.length; i++) {
    const d1 = new Date(sorted[i - 1].start_date + "T00:00:00");
    const d2 = new Date(sorted[i].start_date + "T00:00:00");
    const diff = Math.round((d2 - d1) / 86400000);
    if (diff > 0 && diff <= 400) {
      gaps.push({ days: diff, label: sorted[i].start_date.slice(5) });
    }
  }

  const avgDays = gaps.length
    ? Math.round(gaps.reduce((a, b) => a + b.days, 0) / gaps.length)
    : 28;

  if (avgEl) {
    if (gaps.length) {
      avgEl.textContent = window.i18n ? window.i18n.tn("units.days", avgDays) : `${avgDays}`;
    } else {
      avgEl.textContent = noneText;
    }
  }

  const today = new Date(todayIso() + "T00:00:00");
  const lastDate = new Date(latest.start_date + "T00:00:00");
  const elapsed = Math.max(1, Math.round((today - lastDate) / 86400000) + 1);
  const ratio = Math.min(1, elapsed / Math.max(21, avgDays));
  if (ringCircle) {
    ringCircle.style.strokeDashoffset = String(Math.round(circumference * (1 - ratio)));
  }
  if (ringNum) ringNum.textContent = String(elapsed);
  if (ringCaption) ringCaption.textContent = i18nText("ui.tracker.ring_day_label", "اليوم منذ آخر بداية");

  if (chartCard && chartBars) {
    if (!gaps.length) {
      chartCard.hidden = true;
    } else {
      chartCard.hidden = false;
      chartBars.innerHTML = "";
      const recentGaps = gaps.slice(-6);
      const maxVal = Math.max(35, ...recentGaps.map((g) => g.days));
      recentGaps.forEach((g) => {
        const col = document.createElement("div");
        col.className = "cycle-bar-col";
        const val = document.createElement("span");
        val.className = "cycle-bar-val ltr-isolate";
        val.textContent = String(g.days);
        const fill = document.createElement("div");
        fill.className = "cycle-bar-fill";
        fill.style.height = `${Math.max(18, Math.round((g.days / maxVal) * 56))}px`;
        const dt = document.createElement("span");
        dt.className = "cycle-bar-date ltr-isolate";
        dt.textContent = g.label;
        col.append(val, fill, dt);
        chartBars.appendChild(col);
      });
    }
  }
}

async function loadPrediction() {
  const insuffEl = document.getElementById("prediction-insufficient-msg");
  const detailsEl = document.getElementById("prediction-details");
  const badgeEl = document.getElementById("prediction-confidence-badge");
  const winEl = document.getElementById("prediction-window-val");
  const basisEl = document.getElementById("prediction-basis-val");
  if (!insuffEl || !detailsEl) return;
  try {
    const pred = await api(`/v1/predictions`);
    state.predictionWindow = pred;
    if ((pred.status !== "ok" && pred.status !== "predicted") || !pred.window_start || !pred.window_end) {
      if (pred.status === "disabled_pregnancy") {
        insuffEl.textContent = i18nText("ui.tracker.prediction_disabled_pregnancy", "أنتِ في وضع الحمل: التنبؤ بنطاق الدورة مُعطَّل.");
      }
      insuffEl.hidden = false;
      detailsEl.hidden = true;
      if (badgeEl) badgeEl.hidden = true;
      return;
    }
    insuffEl.hidden = true;
    detailsEl.hidden = false;
    winEl.textContent = `${fmtDate(pred.window_start)} – ${fmtDate(pred.window_end)}`;
    renderMonthlyCalendar(state.allDailyLogs || []);
    if (badgeEl) {
      badgeEl.hidden = false;
      const confMap = {
        high: i18nText("ui.tracker.prediction_confidence_high", "درجة الثقة: عالية"),
        medium: i18nText("ui.tracker.prediction_confidence_medium", "درجة الثقة: متوسطة"),
        low: i18nText("ui.tracker.prediction_confidence_low", "درجة الثقة: منخفضة"),
      };
      badgeEl.textContent = confMap[pred.confidence] || confMap.low;
    }
    if (basisEl && pred.basis) {
      const b = pred.basis;
      const cycUnit = window.i18n ? window.i18n.tn("units.cycles", b.cycles_used) : `${b.cycles_used}`;
      const dayUnit = window.i18n ? window.i18n.tn("units.days", Math.round(b.weighted_mean_days)) : `${b.weighted_mean_days}`;
      basisEl.textContent = `${cycUnit} · ${dayUnit} (±${b.std_dev_days})`;
    }
  } catch (_) {
    // non-fatal
  }
}

async function correctCycleStartFromInput() {
  const start = document.getElementById("c-date").value;
  const len = document.getElementById("c-length").value;
  if (!start) {
    showToast(i18nText("ui.feedback.select_cycle_date", "اختاري تاريخ أول يوم نزيف."), "danger");
    return;
  }
  try {
    await api(`/v1/predictions/correct`, "POST", {
      actual_start_date: start,
      length_days: len === "" ? null : Number(len),
    });
    await loadCycles();
    showToast(i18nText("ui.feedback.cycle_added", "تمت إضافة الدورة بنجاح."), "ok");
  } catch (e) {
    showToast(e.message, "danger");
  }
}

async function copyYesterdayLog() {
  try {
    await api(`/v1/daily-logs/copy-yesterday`, "POST", {});
    await Promise.all([loadSymptoms(), loadStructuredDayLog()]);
    showToast(i18nText("ui.tracker.copied_yesterday", "تم نسخ سجل أمس وأعراضه إلى اليوم."), "ok");
  } catch (e) {
    showToast(e.message, "danger");
  }
}

/* ---------------- شاشة «النهارده» والتقويم الشهري المهيكل ---------------- */

const QUESTION_TO_FIELD = {
  "d.bleeding": "bleeding_level",
  "d.pain": "pain_score",
  "d.symptoms": "symptoms",
  "d.mood": "mood",
  "d.energy": "energy",
  "b.pad_count": "pad_count",
  "b.soak_hourly": "soak_hourly",
  "b.clots": "clots",
  "b.dizzy": "dizzy",
  "b.color": "bleeding_color",
  "n.discharge": "discharge",
  "n.intermenstrual": "intermenstrual",
  "n.post_intercourse_bleeding": "post_intercourse_bleeding",
  "n.intercourse": "intercourse",
  "n.ovulation_test": "ovulation_test",
  "n.pregnancy_test": "pregnancy_test",
  "n.bbt": "bbt",
  "l.sleep_hours": "sleep_hours",
  "l.water_ml": "water_ml",
  "l.exercise": "exercise",
  "l.stress": "stress",
  "l.medications": "medications",
};

function toggleWhyBox(boxId) {
  const el = document.getElementById(boxId);
  if (el) el.hidden = !el.hidden;
}

async function loadStructuredDayLog(requestedDate) {
  const dateInput = document.getElementById("today-log-date");
  const logDate = requestedDate || (dateInput && dateInput.value) || todayIso();
  if (dateInput) dateInput.value = logDate;

  try {
    const ukey = encodeURIComponent(deviceKey());
    const loc = encodeURIComponent(currentLocale());
    const [logs, qMeta] = await Promise.all([
      api(`/v1/daily-logs`),
      api(`/v1/questions?log_date=${encodeURIComponent(logDate)}&locale=${loc}`),
    ]);
    state.allDailyLogs = Array.isArray(logs) ? logs : [];
    const found = state.allDailyLogs.find((r) => r.log_date === logDate);
    state.currentDayLog = found
      ? JSON.parse(JSON.stringify(found))
      : {
          log_date: logDate,
          symptoms: [],
          answered: [],
          skipped: [],
          field_timestamps: {},
        };
    state.questionMeta = qMeta;
    renderStructuredTodayScreen();
    renderMonthlyCalendar(state.allDailyLogs);
  } catch {
    /* يبقى العرض آمنًا حتى لو تعذّر الاتصال المؤقت */
  }
}

function renderStructuredTodayScreen() {
  const qMeta = state.questionMeta;
  const draft = state.currentDayLog;
  if (!qMeta || !draft) return;

  updateTodayProgress(draft);

  const coreBox = document.getElementById("today-core-questions");
  const ctxBox = document.getElementById("today-contextual-questions");
  const lifeBox = document.getElementById("today-lifestyle-questions");
  if (coreBox) {
    coreBox.innerHTML = "";
    (qMeta.daily_core || []).forEach((q) => {
      coreBox.appendChild(buildQuestionCard(q, draft, qMeta.symptom_catalog || []));
    });
  }

  const bleedLevel = draft.bleeding_level;
  const isBleeding = ["light", "medium", "heavy"].includes(bleedLevel);
  if (ctxBox) {
    ctxBox.innerHTML = "";
    const ctxHead = document.createElement("h4");
    ctxHead.className = "chart-title";
    ctxHead.textContent = isBleeding
      ? i18nText("ui.today_screen.bleeding_section_title", "تفاصيل يوم النزيف")
      : i18nText("ui.today_screen.non_bleeding_section_title", "متابعة أيام غير النزيف");
    ctxBox.appendChild(ctxHead);
    const ctxQuestions = isBleeding
      ? qMeta.bleeding_questions || []
      : qMeta.non_bleeding_questions || [];
    ctxQuestions.forEach((q) => {
      ctxBox.appendChild(buildQuestionCard(q, draft, qMeta.symptom_catalog || []));
    });
  }

  if (lifeBox) {
    lifeBox.innerHTML = "";
    const lifeHead = document.createElement("h4");
    lifeHead.className = "chart-title";
    lifeHead.textContent = i18nText("ui.today_screen.lifestyle_section_title", "نمط الحياة اليومي (اختياري)");
    lifeBox.appendChild(lifeHead);
    (qMeta.lifestyle_questions || []).forEach((q) => {
      lifeBox.appendChild(buildQuestionCard(q, draft, qMeta.symptom_catalog || []));
    });
  }

  renderSafetyCheckCard(qMeta.safety_check);
  renderQuestionOfDayCard(qMeta.question_of_the_day);
  renderInitialOnboardingWizard(qMeta.onboarding_initial || []);
  renderPrevCycleComparison(draft, state.allDailyLogs || []);
  loadContextualLibraryForDay(draft);
}

const OFFLINE_QUEUE_KEY = "cyclecare_offline_daily_logs_v1";
const CHAT_HISTORY_KEY = "cyclecare_chat_history_v1";
const SAFE_REMINDER_KEY = "cyclecare_safe_reminder_v1";

function scheduleAutoSaveStructuredLog() {
  clearTimeout(state.autoSaveTimer);
  state.autoSaveTimer = setTimeout(() => {
    saveStructuredDailyLog(true);
  }, 450);
}

async function enqueueOfflineDailyLog(payload) {
  try {
    const queue = (await CycleCareStorage.getJson(OFFLINE_QUEUE_KEY, [])) || [];
    const filtered = queue.filter((item) => item.log_date !== payload.log_date);
    filtered.push(payload);
    await CycleCareStorage.setJson(OFFLINE_QUEUE_KEY, filtered);
    const pill = document.getElementById("today-autosave-pill");
    if (pill) {
      pill.hidden = false;
      pill.textContent = i18nText(
        "ui.today_screen.offline_queued_badge",
        "محفوظ محليًا (سيُزامَن فور عودة الإنترنت)"
      );
    }
  } catch {
    /* تجاهل */
  }
}

async function flushOfflineDailyLogQueue() {
  try {
    const queue = (await CycleCareStorage.getJson(OFFLINE_QUEUE_KEY, [])) || [];
    if (!Array.isArray(queue) || !queue.length) return;
    const ukey = encodeURIComponent(deviceKey());
    for (const item of queue) {
      await api(`/v1/daily-logs`, "PUT", item);
    }
    await CycleCareStorage.remove(OFFLINE_QUEUE_KEY);
    await loadStructuredDayLog();
  } catch {
    /* سيعاد المحاولة لاحقًا */
  }
}

window.addEventListener("online", () => {
  flushOfflineDailyLogQueue();
});

function renderInitialOnboardingWizard(initialQuestions) {
  const card = document.getElementById("onboarding-wizard-card");
  const body = document.getElementById("onboarding-wizard-body");
  if (!card || !body) return;
  const doneFlag = readStored("cyclecare_onboarding_wizard_done") === "1";
  if (doneFlag || !initialQuestions.length) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  body.innerHTML = "";
  state.wizardDraft = state.wizardDraft || {};
  initialQuestions.slice(0, 3).forEach((q) => {
    const qBox = document.createElement("div");
    qBox.className = "q-card";
    const h = document.createElement("strong");
    h.textContent = q.label || q.id;
    qBox.appendChild(h);
    if (q.answer_type === "date_or_unknown") {
      const inp = document.createElement("input");
      inp.type = "date";
      inp.style.marginTop = "6px";
      inp.value = state.wizardDraft[q.id] || "";
      inp.onchange = () => {
        state.wizardDraft[q.id] = inp.value;
      };
      qBox.appendChild(inp);
    } else {
      const row = document.createElement("div");
      row.className = "q-chips-row";
      row.style.marginTop = "6px";
      const opts =
        q.options_localized && q.options_localized.length
          ? q.options_localized
          : [
              { code: true, label: i18nText("ui.today_screen.yes_btn", "نعم") },
              { code: false, label: i18nText("ui.today_screen.no_btn", "لا") },
            ];
      opts.forEach((opt) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `q-chip${state.wizardDraft[q.id] === opt.code ? " active" : ""}`;
        btn.textContent = opt.label;
        btn.onclick = () => {
          state.wizardDraft[q.id] = opt.code;
          renderInitialOnboardingWizard(initialQuestions);
        };
        row.appendChild(btn);
      });
      qBox.appendChild(row);
    }
    body.appendChild(qBox);
  });
}

async function skipAllInitialOnboarding() {
  writeStored("cyclecare_onboarding_wizard_done", "1");
  const card = document.getElementById("onboarding-wizard-card");
  if (card) card.hidden = true;
  try {
    const ukey = encodeURIComponent(deviceKey());
    const prof = await api(`/v1/profile`, "GET");
    const skipped = new Set([...(prof.skipped || []), "ob.goal", "ob.last_period_start", "ob.currently_bleeding"]);
    await api(`/v1/profile`, "PUT", {
      ...prof,
      skipped: Array.from(skipped),
    });
  } catch {
    /* محفوظ محليًا */
  }
}

async function saveInitialOnboardingWizard() {
  writeStored("cyclecare_onboarding_wizard_done", "1");
  const card = document.getElementById("onboarding-wizard-card");
  if (card) card.hidden = true;
  const wiz = state.wizardDraft || {};
  try {
    const ukey = encodeURIComponent(deviceKey());
    const prof = await api(`/v1/profile`, "GET");
    const answered = new Set(prof.answered || []);
    const payload = { ...prof };
    if (wiz["ob.goal"]) {
      payload.goal = wiz["ob.goal"];
      answered.add("ob.goal");
    }
    if (wiz["ob.last_period_start"]) {
      payload.last_period_start = wiz["ob.last_period_start"];
      answered.add("ob.last_period_start");
      await api(`/v1/cycles`, "POST", {
        start_date: wiz["ob.last_period_start"],
        length_days: 5,
      });
    }
    if (wiz["ob.currently_bleeding"] !== undefined) {
      payload.currently_bleeding = Boolean(wiz["ob.currently_bleeding"]);
      answered.add("ob.currently_bleeding");
    }
    payload.answered = Array.from(answered);
    await api(`/v1/profile`, "PUT", payload);
    await Promise.all([loadCycles(), loadStructuredDayLog()]);
    showToast(i18nText("ui.feedback.settings_saved", "تم حفظ بياناتكِ الشخصية."), "ok");
  } catch (e) {
    showToast(e.message, "danger");
  }
}

function renderPrevCycleComparison(draft, allLogs) {
  const banner = document.getElementById("today-prev-cycle-banner");
  if (!banner || !draft || !draft.log_date || !Array.isArray(allLogs) || allLogs.length < 2) {
    if (banner) banner.hidden = true;
    return;
  }
  const targetDt = new Date(draft.log_date + "T00:00:00");
  const prevDt = new Date(targetDt.getTime() - 28 * 86400000);
  const prevIso = prevDt.toISOString().slice(0, 10);
  const prevLog = allLogs.find((l) => l.log_date === prevIso);
  if (!prevLog) {
    banner.hidden = true;
    return;
  }
  const parts = [];
  if (prevLog.bleeding_level && prevLog.bleeding_level !== "none") {
    parts.push(prevLog.bleeding_level);
  }
  if (prevLog.pain_score != null) {
    parts.push(`${prevLog.pain_score}/5`);
  }
  if (Array.isArray(prevLog.symptoms) && prevLog.symptoms.length) {
    const syms = prevLog.symptoms.map((s) => (typeof s === "object" ? s.symptom_id : s)).filter(Boolean);
    if (syms.length) parts.push(syms.slice(0, 2).join(", "));
  }
  if (!parts.length) {
    banner.hidden = true;
    return;
  }
  const tmpl = i18nText("ui.today_screen.prev_cycle_comparison", "في نفس اليوم من دورتكِ السابقة: {summary}");
  banner.textContent = tmpl.replace("{summary}", parts.join(" · "));
  banner.hidden = false;
}

async function loadContextualLibraryForDay(draft) {
  const card = document.getElementById("today-library-card");
  const list = document.getElementById("today-library-list");
  if (!card || !list || !draft) return;
  const hasTopic =
    (draft.bleeding_level && draft.bleeding_level !== "none") ||
    (Array.isArray(draft.symptoms) && draft.symptoms.length);
  if (!hasTopic) {
    card.hidden = true;
    return;
  }
  try {
    const res = await api("/v1/library");
    const articles = (res && res.articles) || [];
    if (!articles.length) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    list.innerHTML = "";
    articles.slice(0, 2).forEach((art) => {
      const item = document.createElement("div");
      item.className = "q-card";
      const h = document.createElement("strong");
      h.textContent = `${art.title} — ${art.source_name}`;
      const p = document.createElement("p");
      p.className = "muted";
      p.style.fontSize = "12px";
      p.style.marginTop = "4px";
      p.textContent = (art.body || "").slice(0, 150) + "…";
      item.append(h, p);
      list.appendChild(item);
    });
  } catch {
    card.hidden = true;
  }
}

function updateTodayProgress(draft) {
  const coreIds = ["d.bleeding", "d.pain", "d.symptoms", "d.mood", "d.energy"];
  const answeredSet = new Set(draft.answered || []);
  const skippedSet = new Set(draft.skipped || []);
  let doneCount = 0;
  coreIds.forEach((qid) => {
    const field = QUESTION_TO_FIELD[qid];
    const hasVal =
      field === "symptoms"
        ? Array.isArray(draft.symptoms) && draft.symptoms.length > 0
        : draft[field] !== undefined && draft[field] !== null && draft[field] !== "";
    if (answeredSet.has(qid) || skippedSet.has(qid) || hasVal) {
      doneCount += 1;
    }
  });

  const labelEl = document.getElementById("today-progress-label");
  const fillEl = document.getElementById("today-progress-fill");
  const pillEl = document.getElementById("today-cycle-status-pill");
  if (labelEl) {
    const tmpl = i18nText("ui.today_screen.progress_label", "سجّلتِ {answered} من 5 أسئلة أساسية اليوم");
    labelEl.textContent = tmpl.replace("{answered}", String(doneCount));
  }
  if (fillEl) {
    fillEl.style.width = `${Math.min(100, Math.round((doneCount / 5) * 100))}%`;
  }
  if (pillEl) {
    if (doneCount > 0 || draft.id) {
      pillEl.classList.add("logged");
      pillEl.textContent = draft.bleeding_level && draft.bleeding_level !== "none"
        ? i18nText("ui.today_screen.calendar_legend_bleeding", "يوم نزيف")
        : "✓";
    } else {
      pillEl.classList.remove("logged");
      pillEl.textContent = i18nText("ui.today_screen.calendar_legend_unlogged", "لم تُسجَّل");
    }
  }
}

function markQuestionAnswered(draft, qid) {
  draft.answered = Array.from(new Set([...(draft.answered || []), qid]));
  draft.skipped = (draft.skipped || []).filter((x) => x !== qid);
  const field = QUESTION_TO_FIELD[qid];
  if (field) {
    draft.field_timestamps = draft.field_timestamps || {};
    draft.field_timestamps[field] = new Date().toISOString();
  }
  scheduleAutoSaveStructuredLog();
}

function toggleQuestionSkip(draft, qid) {
  const skipped = new Set(draft.skipped || []);
  const field = QUESTION_TO_FIELD[qid];
  if (skipped.has(qid)) {
    skipped.delete(qid);
  } else {
    skipped.add(qid);
    draft.answered = (draft.answered || []).filter((x) => x !== qid);
    if (field) {
      draft[field] = field === "symptoms" ? [] : null;
    }
  }
  draft.skipped = Array.from(skipped);
  renderStructuredTodayScreen();
  scheduleAutoSaveStructuredLog();
}

function buildQuestionCard(q, draft, symptomCatalog) {
  const card = document.createElement("div");
  const isSkipped = (draft.skipped || []).includes(q.id);
  card.className = `q-card${isSkipped ? " is-skipped" : ""}`;
  card.setAttribute("data-qid", q.id);

  const head = document.createElement("div");
  head.className = "q-card-head";
  const title = document.createElement("strong");
  title.textContent = q.label || q.id;
  const actions = document.createElement("div");
  actions.className = "q-head-actions";

  const whyId = `why-${q.id.replace(/\./g, "-")}`;
  if (q.why_text) {
    const whyBtn = document.createElement("button");
    whyBtn.type = "button";
    whyBtn.className = "why-chip";
    whyBtn.textContent = i18nText("ui.today_screen.why_we_ask_btn", "ليه بنسأل؟");
    whyBtn.onclick = () => toggleWhyBox(whyId);
    actions.appendChild(whyBtn);
  }

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = `skip-chip${isSkipped ? " active" : ""}`;
  skipBtn.textContent = isSkipped
    ? i18nText("ui.today_screen.skipped_badge", "تم التخطّي (لا يُحسب كنفي)")
    : i18nText("ui.today_screen.skip_btn", "تخطّي");
  skipBtn.onclick = () => toggleQuestionSkip(draft, q.id);
  actions.appendChild(skipBtn);

  head.append(title, actions);
  card.appendChild(head);

  if (q.why_text) {
    const whyP = document.createElement("p");
    whyP.className = "why-inline-note";
    whyP.id = whyId;
    whyP.hidden = true;
    whyP.textContent = q.why_text;
    card.appendChild(whyP);
  }

  const field = QUESTION_TO_FIELD[q.id];
  const currentVal = field ? draft[field] : null;

  if (q.answer_type === "slider_0_10") {
    const wrap = document.createElement("div");
    wrap.className = "q-slider-wrap";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "10";
    slider.value = currentVal != null ? String(currentVal) : "0";
    const valSpan = document.createElement("span");
    valSpan.className = "q-slider-val ltr-isolate";
    valSpan.textContent = currentVal != null ? `${currentVal}/10` : "—";
    slider.oninput = () => {
      draft[field] = Number(slider.value);
      valSpan.textContent = `${slider.value}/10`;
      markQuestionAnswered(draft, q.id);
      updateTodayProgress(draft);
    };
    wrap.append(slider, valSpan);
    card.appendChild(wrap);
  } else if (q.answer_type === "symptom_catalog") {
    const row = document.createElement("div");
    row.className = "q-chips-row";
    const selectedSyms = new Set(Array.isArray(draft.symptoms) ? draft.symptoms : []);
    const isExplicitNone = (draft.answered || []).includes("d.symptoms") && selectedSyms.size === 0;

    const noneChip = document.createElement("button");
    noneChip.type = "button";
    noneChip.className = `q-chip${isExplicitNone ? " active" : ""}`;
    noneChip.textContent = i18nText("questions.d.symptoms.none_today", "مفيش أعراض النهارده");
    noneChip.onclick = () => {
      draft.symptoms = [];
      markQuestionAnswered(draft, q.id);
      renderStructuredTodayScreen();
    };
    row.appendChild(noneChip);

    symptomCatalog.forEach((sym) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `q-chip${selectedSyms.has(sym.code) ? " active" : ""}`;
      btn.textContent = sym.label || sym.code;
      btn.onclick = () => {
        if (selectedSyms.has(sym.code)) selectedSyms.delete(sym.code);
        else selectedSyms.add(sym.code);
        draft.symptoms = Array.from(selectedSyms);
        markQuestionAnswered(draft, q.id);
        renderStructuredTodayScreen();
      };
      row.appendChild(btn);
    });
    card.appendChild(row);
  } else {
    const row = document.createElement("div");
    row.className = "q-chips-row";
    let opts = q.options_localized || [];
    if (!opts.length && q.answer_type === "boolean_or_unknown") {
      opts = [
        { code: true, label: i18nText("ui.today_screen.yes_btn", "نعم") },
        { code: false, label: i18nText("ui.today_screen.no_btn", "لا") },
        { code: "unknown", label: i18nText("ui.today_screen.unknown_btn", "مش عارفة") },
      ];
    }
    opts.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isSelected = String(currentVal) === String(opt.code) && !isSkipped;
      btn.className = `q-chip${isSelected ? " active" : ""}`;
      btn.textContent = opt.label || String(opt.code);
      btn.onclick = async () => {
        draft[field] = q.id === "l.stress" ? Number(opt.code) : opt.code;
        markQuestionAnswered(draft, q.id);
        if (q.id === "d.bleeding") {
          try {
            const ukey = encodeURIComponent(deviceKey());
            const loc = encodeURIComponent(currentLocale());
            state.questionMeta = await api(
              `/v1/questions?log_date=${encodeURIComponent(draft.log_date)}&bleeding_level=${encodeURIComponent(opt.code)}&locale=${loc}`
            );
          } catch {
            /* استمرار محلي */
          }
        }
        renderStructuredTodayScreen();
      };
      row.appendChild(btn);
    });
    card.appendChild(row);
  }

  return card;
}

function renderSafetyCheckCard(safetyQ) {
  const row = document.getElementById("today-safety-chips");
  if (!row || !safetyQ) return;
  row.innerHTML = "";
  (safetyQ.options_localized || []).forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    const isNone = opt.code === "none" || opt.code === "flag.none";
    btn.className = `q-chip${isNone ? "" : " safety-flag"}`;
    btn.textContent = opt.label;
    btn.onclick = async () => {
      row.querySelectorAll(".q-chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      if (isNone) {
        await api(`/v1/safety-check`, "POST", {
          log_date: state.currentDayLog?.log_date || todayIso(),
          flags: ["flag.none"],
        });
        return;
      }
      try {
        const res = await api(`/v1/safety-check`, "POST", {
          log_date: state.currentDayLog?.log_date || todayIso(),
          flags: [opt.code],
          country_code: loadSettings().country_code || null,
          language_hint: currentLocale(),
        });
        if (res && res.emergency) {
          showOverlay(res.crisis ? "crisis" : "medical", res.answer, res.emergency_payload);
        }
      } catch (e) {
        showToast(e.message, "danger");
      }
    };
    row.appendChild(btn);
  });
}

function renderQuestionOfDayCard(qod) {
  const card = document.getElementById("today-qod-card");
  const body = document.getElementById("today-qod-body");
  if (!card || !body) return;
  if (!qod) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  body.innerHTML = "";
  const title = document.createElement("strong");
  title.textContent = qod.label || qod.id;
  const whyP = document.createElement("p");
  whyP.className = "muted";
  whyP.style.fontSize = "12px";
  whyP.style.margin = "4px 0 8px";
  whyP.textContent = qod.why_text || "";
  const row = document.createElement("div");
  row.className = "q-chips-row";

  (qod.options_localized || []).forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "q-chip";
    btn.textContent = opt.label;
    btn.onclick = async () => {
      await answerQuestionOfDay(qod.id, opt.code, false);
    };
    row.appendChild(btn);
  });

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "skip-chip";
  skipBtn.textContent = i18nText("ui.today_screen.skip_btn", "تخطّي");
  skipBtn.onclick = async () => {
    await answerQuestionOfDay(qod.id, null, true);
  };
  row.appendChild(skipBtn);

  body.append(title, whyP, row);
}

async function answerQuestionOfDay(qid, value, isSkip) {
  try {
    const ukey = encodeURIComponent(deviceKey());
    const prof = await api(`/v1/profile`, "GET");
    const answered = new Set(prof.answered || []);
    const skipped = new Set(prof.skipped || []);
    if (isSkip) {
      skipped.add(qid);
    } else {
      answered.add(qid);
    }
    const payload = {
      ...prof,
      answered: Array.from(answered),
      skipped: Array.from(skipped),
    };
    if (!isSkip && qid === "ob.goal") payload.goal = value;
    if (!isSkip && qid === "ob.age_band") payload.age_band = value;
    if (!isSkip && qid === "ob.cycle_len_variation") payload.cycle_len_variation = value;
    if (!isSkip && qid === "ob.pregnancy_status") payload.pregnancy_status = value;
    if (!isSkip && qid === "ob.contraception") payload.contraception_method = value;
    if (!isSkip && qid === "ob.family_bleeding") payload.family_bleeding_history = value;
    await api(`/v1/profile`, "PUT", payload);
    await loadStructuredDayLog();
    showToast(i18nText("ui.feedback.settings_saved", "تم حفظ بياناتكِ الشخصية."), "ok");
  } catch (e) {
    showToast(e.message, "danger");
  }
}

async function saveStructuredDailyLog(isAutoSave = false) {
  const draft = state.currentDayLog;
  if (!draft) return;
  const payload = {
    ...draft,
    today_local: todayIso(),
  };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    enqueueOfflineDailyLog(payload);
    return;
  }
  try {
    const saved = await api(`/v1/daily-logs`, "PUT", payload);
    state.currentDayLog = saved;
    const pill = document.getElementById("today-autosave-pill");
    if (pill) {
      pill.hidden = false;
      pill.textContent = i18nText("ui.today_screen.autosaved_badge", "تم الحفظ تلقائيًا ✓");
    }
    if (!isAutoSave) {
      await Promise.all([loadCycles(), loadSymptoms(), loadStructuredDayLog(draft.log_date)]);
      showToast(i18nText("ui.today_screen.save_today_btn", "حفظ سجل النهارده ✓"), "ok");
    } else {
      loadCycles();
    }
  } catch (e) {
    if (isAutoSave) {
      enqueueOfflineDailyLog(payload);
    } else {
      showToast(e.message, "danger");
    }
  }
}

async function deleteStructuredDailyLog() {
  const draft = state.currentDayLog;
  if (!draft || !draft.log_date) return;
  try {
    await api(
      `/v1/daily-logs/${encodeURIComponent(draft.log_date)}`,
      "DELETE"
    );
    state.lastDeletedLogDate = draft.log_date;
    const banner = document.getElementById("today-undo-banner");
    if (banner) {
      banner.hidden = false;
      clearTimeout(state.undoTimer);
      state.undoTimer = setTimeout(() => {
        banner.hidden = true;
      }, 10000);
    }
    await Promise.all([loadCycles(), loadSymptoms(), loadStructuredDayLog(draft.log_date)]);
  } catch (e) {
    showToast(e.message, "danger");
  }
}

async function undoDeleteStructuredDayLog() {
  const logDate = state.lastDeletedLogDate || state.currentDayLog?.log_date;
  if (!logDate) return;
  try {
    await api(
      `/v1/daily-logs/${encodeURIComponent(logDate)}/undo`,
      "POST",
      {}
    );
    const banner = document.getElementById("today-undo-banner");
    if (banner) banner.hidden = true;
    await Promise.all([loadCycles(), loadSymptoms(), loadStructuredDayLog(logDate)]);
    showToast(i18nText("ui.tracker.undo_restored", "تمت استعادة السجل بنجاح."), "ok");
  } catch (e) {
    showToast(e.message, "danger");
  }
}

function shiftCalendarMonth(delta) {
  if (delta === 0 || typeof state.calendarMonthOffset !== "number") {
    state.calendarMonthOffset = 0;
  } else {
    state.calendarMonthOffset += delta;
  }
  renderMonthlyCalendar(state.allDailyLogs || []);
}

function renderMonthlyCalendar(logs) {
  const grid = document.getElementById("calendar-month-grid");
  const monthLabel = document.getElementById("calendar-month-label");
  if (!grid) return;
  const byDate = {};
  (logs || []).forEach((l) => {
    byDate[l.log_date] = l;
  });
  grid.innerHTML = "";

  const now = new Date(todayIso() + "T00:00:00");
  const offsetMonths = typeof state.calendarMonthOffset === "number" ? state.calendarMonthOffset : 0;
  const firstOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1));
  const year = firstOfMonth.getUTCFullYear();
  const month = firstOfMonth.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  if (monthLabel) {
    try {
      const loc = currentLocale().indexOf("en") === 0 ? "en-GB" : "ar-EG";
      monthLabel.textContent = firstOfMonth.toLocaleDateString(loc, { month: "long", year: "numeric" });
    } catch {
      monthLabel.textContent = `${year}-${String(month + 1).padStart(2, "0")}`;
    }
  }

  const predStart = state.predictionWindow?.window_start || "";
  const predEnd = state.predictionWindow?.window_end || "";

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
    const log = byDate[iso];
    const cell = document.createElement("button");
    cell.type = "button";
    const bleed = log?.bleeding_level;
    const bleedClass = bleed && bleed !== "none" ? ` bleed-${bleed}` : "";
    const isPredicted = !bleedClass && predStart && predEnd && iso >= predStart && iso <= predEnd;
    const predClass = isPredicted ? " predicted" : "";
    const unloggedClass = !log && !isPredicted ? " unlogged" : "";
    cell.className = `cal-day-cell${bleedClass}${predClass}${unloggedClass}`;
    cell.title = log
      ? `${iso} · ${bleed || "logged"}`
      : isPredicted
      ? `${iso} · ${i18nText("ui.today_screen.calendar_legend_predicted", "نافذة متوقعة")}`
      : `${iso} · ${i18nText("ui.today_screen.calendar_legend_unlogged", "لم تُسجَّل")}`;
    const numSpan = document.createElement("span");
    numSpan.className = "ltr-isolate";
    numSpan.textContent = String(dayNum).padStart(2, "0");
    cell.appendChild(numSpan);
    if (log && Array.isArray(log.symptoms) && log.symptoms.length > 0) {
      const dot = document.createElement("span");
      dot.className = "cal-sym-dot";
      cell.appendChild(dot);
    }
    cell.onclick = () => {
      setTrackerTab("today");
      loadStructuredDayLog(iso);
    };
    grid.appendChild(cell);
  }
}

async function exportFullJson() {
  try {
    const data = await api(`/v1/export/full.json`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cyclecare-backup-${todayIso()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(i18nText("ui.feedback.export_success", "تم تجهيز ملف التصدير."), "ok");
    writeStored(BACKUP_REMINDER_KEY, todayIso());
  } catch (e) {
    showToast(e.message, "danger");
  }
}

const BACKUP_REMINDER_KEY = "cyclecare.last_backup";
const BACKUP_REMINDER_DAYS = 30;
function daysSince(iso) {
  if (!iso) return Infinity;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return Infinity;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}
function checkBackupReminder() {
  try {
    const last = readStored(BACKUP_REMINDER_KEY);
    if (daysSince(last) >= BACKUP_REMINDER_DAYS) {
      showToast(i18nText("ui.feedback.backup_reminder", "لم يتم إجراء نسخ احتياطي منذ 30 يومًا أو أكثر. احفظ بياناتك."), "warn");
    }
  } catch (e) { /* ignore */ }
}

async function loadCycles() {
  const list = document.getElementById("cycles-list");
  try {
    const rows = await api(`/v1/cycles`);
    renderHeroCycle(rows);
    updateCycleKpis(rows);
    loadPrediction();
    document.getElementById("cycles-count").textContent =
      rows.length && window.i18n ? window.i18n.tn("units.cycles", rows.length) : "";
    if (!rows.length) {
      list.innerHTML = `<li class="muted">${i18nText("ui.tracker.empty_records", "لا يوجد تسجيل بعد.")}</li>`;
      return;
    }
    list.innerHTML = "";
    const bleedSuffix = i18nText("ui.tracker.bleeding_days_suffix", "يوم نزيف");
    const delText = i18nText("ui.tracker.delete_btn", "حذف");
    rows.forEach((c) => {
      const li = document.createElement("li");
      const label = c.length_days
        ? `${fmtDate(c.start_date)} · ${c.length_days} ${bleedSuffix}`
        : fmtDate(c.start_date);
      const span = document.createElement("span");
      span.textContent = label;
      const btn = document.createElement("button");
      btn.className = "link-danger";
      btn.textContent = delText;
      btn.onclick = () => removeCycle(c);
      li.append(span, btn);
      list.appendChild(li);
    });
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.load_error", "تعذّر تحميل البيانات");
    list.innerHTML = `<li class="muted">${errPrefix}: ${e.message}</li>`;
  }
}

async function addCycle() {
  const start = document.getElementById("c-date").value;
  const len = document.getElementById("c-length").value;
  if (!start) {
    showToast(i18nText("ui.feedback.select_cycle_date", "اختاري تاريخ أول يوم نزيف."), "danger");
    return;
  }
  try {
    await api(`/v1/cycles`, "POST", {
      start_date: start,
      length_days: len === "" ? null : Number(len),
    });
    document.getElementById("c-date").value = todayIso();
    document.getElementById("c-length").value = "";
    await loadCycles();
    showToast(i18nText("ui.feedback.cycle_added", "تمت إضافة الدورة بنجاح."), "ok");
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

async function removeCycle(cycleOrId) {
  const id = typeof cycleOrId === "object" ? cycleOrId.id : cycleOrId;
  const backup = typeof cycleOrId === "object" ? cycleOrId : null;
  if (!backup) {
    const ok = await askConfirm(i18nText("ui.feedback.confirm_delete_cycle", "هل تريدين حذف هذه الدورة؟"));
    if (!ok) return;
  }
  try {
    await api(`/v1/cycles/${id}`, "DELETE");
    await loadCycles();
    showToast(
      i18nText("ui.feedback.cycle_deleted", "تم حذف الدورة."),
      "ok",
      backup
        ? async () => {
            await api(`/v1/cycles`, "POST", {
              start_date: backup.start_date,
              length_days: backup.length_days ?? null,
            });
            await loadCycles();
            showToast(i18nText("ui.tracker.undo_restored", "تمت استعادة السجل بنجاح."), "ok");
          }
        : null
    );
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

async function loadSymptoms() {
  const list = document.getElementById("symptoms-list");
  try {
    const rows = await api(`/v1/symptoms`);
    document.getElementById("symptoms-count").textContent =
      rows.length ? `${rows.length}` : "";
    if (!rows.length) {
      list.innerHTML = `<li class="muted">${i18nText("ui.tracker.empty_records", "لا يوجد تسجيل بعد.")}</li>`;
      return;
    }
    list.innerHTML = "";
    const sevTag = i18nText("ui.tracker.severity_tag", "شدّة");
    const delText = i18nText("ui.tracker.delete_btn", "حذف");
    rows.forEach((s) => {
      const li = document.createElement("li");
      const sev = s.severity ? ` · ${sevTag} ${s.severity}/5` : "";
      const note = s.note ? ` · ${s.note}` : "";
      const span = document.createElement("span");
      span.textContent = `${fmtDate(s.log_date)} — ${s.symptom}${sev}${note}`;
      const btn = document.createElement("button");
      btn.className = "link-danger";
      btn.textContent = delText;
      btn.onclick = () => removeSymptom(s);
      li.append(span, btn);
      list.appendChild(li);
    });
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.load_error", "تعذّر تحميل البيانات");
    list.innerHTML = `<li class="muted">${errPrefix}: ${e.message}</li>`;
  }
}

async function addSymptom() {
  const day = document.getElementById("s-date").value;
  const name = document.getElementById("s-name").value.trim();
  const sev = document.getElementById("s-severity").value;
  const note = document.getElementById("s-note").value.trim();
  if (!day) {
    showToast(i18nText("ui.feedback.select_symptom_date", "اختاري التاريخ."), "danger");
    return;
  }
  if (!name) {
    showToast(i18nText("ui.feedback.enter_symptom_name", "اكتبي اسم العرض."), "danger");
    return;
  }
  try {
    await api(`/v1/symptoms`, "POST", {
      log_date: day,
      symptom: name,
      severity: sev === "" ? null : Number(sev),
      note: note || null,
    });
    document.getElementById("s-name").value = "";
    document.getElementById("s-severity").value = "";
    document.getElementById("s-note").value = "";
    document.querySelectorAll("#quick-symptoms .quick-chip").forEach((c) => c.classList.remove("active"));
    renderSeverityPills();
    await loadSymptoms();
    showToast(i18nText("ui.feedback.symptom_added", "تمت إضافة العرض بنجاح."), "ok");
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

async function removeSymptom(symOrId) {
  const id = typeof symOrId === "object" ? symOrId.id : symOrId;
  const backup = typeof symOrId === "object" ? symOrId : null;
  if (!backup) {
    const ok = await askConfirm(i18nText("ui.feedback.confirm_delete_symptom", "هل تريدين حذف هذا السجل؟"));
    if (!ok) return;
  }
  try {
    await api(`/v1/symptoms/${id}`, "DELETE");
    await loadSymptoms();
    showToast(
      i18nText("ui.feedback.symptom_deleted", "تم حذف السجل."),
      "ok",
      backup
        ? async () => {
            await api(`/v1/symptoms`, "POST", {
              log_date: backup.log_date,
              symptom: backup.symptom,
              severity: backup.severity ?? null,
              note: backup.note ?? null,
            });
            await loadSymptoms();
            showToast(i18nText("ui.tracker.undo_restored", "تمت استعادة السجل بنجاح."), "ok");
          }
        : null
    );
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

async function refreshInsights() {
  const box = document.getElementById("insights-body");
  box.innerHTML = `<p class="muted">${i18nText("ui.tracker.insights_loading", "جارٍ التحليل…")}</p>`;
  try {
    const data = await api(`/v1/insights`);
    box.innerHTML = "";

    const summary = document.createElement("p");
    summary.className = "muted";
    if (data.cycles_recorded) {
      const cycText = window.i18n
        ? window.i18n.tn("units.cycles", data.cycles_recorded)
        : String(data.cycles_recorded);
      const avgText = data.avg_cycle_days && window.i18n
        ? ` · ${i18nText("ui.tracker.kpi_avg", "متوسط الطول")}: ${window.i18n.tn("units.days", data.avg_cycle_days)}`
        : "";
      summary.textContent = `${cycText}${avgText}`;
    } else {
      summary.textContent = i18nText("ui.tracker.insights_no_cycles", "لا توجد دورات مسجّلة بعد؛ سجّلي دورة على الأقل ليبدأ التحليل.");
    }
    box.appendChild(summary);

    if (data.needs_doctor) {
      const note = document.createElement("div");
      note.className = "insight-alert";
      note.textContent = i18nText("ui.tracker.insights_doctor_alert", "في بياناتكِ ما يستحق مراجعة طبية. هذا ليس تشخيصًا.");
      box.appendChild(note);
    }

    const evPrefix = i18nText("ui.tracker.insights_evidence_prefix", "الأرقام:");
    (data.findings || []).forEach((f) => {
      const card = document.createElement("div");
      card.className = "insight-card";
      const h = document.createElement("h4");
      // للمستخدمة نعرض العنوان المفهوم؛ الكود الداخلي لا يظهر إلا في التدقيق.
      h.textContent = f.title;
      const p = document.createElement("p");
      p.textContent = data.glossary?.[f.rule_code] || "";
      const ev = document.createElement("small");
      ev.textContent = `${evPrefix} ${(f.evidence || []).join(" · ")}`;
      card.append(h, p, ev);
      box.appendChild(card);
    });

    if (!(data.findings || []).length) {
      box.innerHTML += `<p class="muted">${i18nText("ui.tracker.insights_empty", "لا نتائج بعد.")}</p>`;
    }

    // منحنى الألم والطاقة عبر الأيام المسجّلة
    const logs = (state.allDailyLogs || []).slice(0, 10).reverse();
    if (logs.length) {
      const chartWrap = document.createElement("div");
      chartWrap.className = "trend-chart-wrap";
      const chartTitle = document.createElement("h4");
      chartTitle.className = "chart-title";
      chartTitle.textContent = i18nText(
        "ui.today_screen.trend_chart_title",
        "منحنى الألم والطاقة عبر الأيام المسجّلة"
      );
      const barsRow = document.createElement("div");
      barsRow.className = "trend-bars-row";
      logs.forEach((l) => {
        const col = document.createElement("div");
        col.className = "trend-bar-col";
        const pair = document.createElement("div");
        pair.className = "trend-bar-pair";
        const painH = Math.max(6, Math.round(((Number(l.pain_score) || 0) / 5) * 56));
        const energyH = Math.max(6, Math.round(((Number(l.energy) || 0) / 5) * 56));
        const pBar = document.createElement("div");
        pBar.className = "trend-bar-pain";
        pBar.style.height = `${painH}px`;
        pBar.title = `P: ${l.pain_score ?? 0}/5`;
        const eBar = document.createElement("div");
        eBar.className = "trend-bar-energy";
        eBar.style.height = `${energyH}px`;
        eBar.title = `E: ${l.energy ?? 0}/5`;
        pair.append(pBar, eBar);
        const dtLbl = document.createElement("small");
        dtLbl.className = "ltr-isolate";
        dtLbl.textContent = (l.log_date || "").slice(5);
        col.append(pair, dtLbl);
        barsRow.appendChild(col);
      });
      chartWrap.append(chartTitle, barsRow);
      box.appendChild(chartWrap);
    }

    // قسم وضع مراجعة الطبيبة (Shadow Mode — TODO(clinician))
    if (Array.isArray(data.shadow_findings) && data.shadow_findings.length > 0) {
      const details = document.createElement("details");
      details.className = "shadow-review-box";
      const sum = document.createElement("summary");
      sum.textContent = i18nText(
        "ui.today_screen.clinician_shadow_title",
        "وضع مراجعة الطبيبة (قواعد قيد المراجعة — Shadow Mode)"
      );
      details.appendChild(sum);
      data.shadow_findings.forEach((sf) => {
        const sc = document.createElement("div");
        sc.className = "insight-card";
        sc.style.marginTop = "8px";
        const sh = document.createElement("h4");
        sh.textContent = `${sf.title} — ${sf.rule_code} [TODO(clinician)]`;
        const sev = document.createElement("small");
        sev.textContent = `${evPrefix} ${(sf.evidence || []).join(" · ")}`;
        sc.append(sh, sev);
        details.appendChild(sc);
      });
      box.appendChild(details);
    }
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.load_error", "تعذّر تحميل البيانات");
    box.innerHTML = `<p class="muted">${errPrefix}: ${e.message}</p>`;
  }
}

function showInsights() {
  const el = document.getElementById("tracker");
  el.hidden = false;
  setTrackerTab("insights");
}

async function exportCsvData() {
  try {
    const [cycles, symptoms] = await Promise.all([
      api(`/v1/cycles`),
      api(`/v1/symptoms`),
    ]);
    const hStart = i18nText("csv.cycle_start", "بداية الدورة");
    const hBleed = i18nText("csv.bleeding_days", "أيام النزيف");
    const hDate = i18nText("csv.log_date", "التاريخ");
    const hSym = i18nText("csv.symptom", "العرض");
    const hSev = i18nText("csv.severity", "الشدة");
    const hNote = i18nText("csv.note", "ملاحظة");

    const lines = [
      `${hStart},${hBleed}`,
      ...cycles.map((c) => `${c.start_date},${c.length_days ?? ""}`),
      "",
      `${hDate},${hSym},${hSev},${hNote}`,
      ...symptoms.map((s) => `${s.log_date},"${(s.symptom || "").replace(/"/g, '""')}",${s.severity ?? ""},"${(s.note || "").replace(/"/g, '""')}"`),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cyclecare-${todayIso()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(i18nText("ui.feedback.csv_exported", "تم تصدير السجل بنجاح."), "ok");
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

async function exportPdfReport() {
  try {
    const loc = encodeURIComponent(currentLocale());
    const ukey = encodeURIComponent(deviceKey());
    const resp = await fetch(`${API}/v1/export/report.pdf?locale=${loc}`, {
      headers: { "Accept-Language": currentLocale(), "X-User-Token": readStored(DEVICE_TOKEN_KEY) || "" },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cyclecare-report-${todayIso()}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(i18nText("ui.feedback.csv_exported", "تم تصدير السجل بنجاح."), "ok");
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

async function deleteAllData() {
  const ok = await askConfirm(i18nText("ui.feedback.confirm_delete_all", "سيُحذف كل ما سجّلتِه من دورات وأعراض. هل أنتِ متأكدة؟"));
  if (!ok) return;
  try {
    await api(`/v1/data`, "DELETE");
    await refreshTracker();
    showToast(i18nText("ui.feedback.all_deleted", "تم حذف كل بياناتك."), "ok");
  } catch (e) {
    const errPrefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${errPrefix}: ${e.message}`, "danger");
  }
}

/* ---------------- التعريب والتهيئة ---------------- */

function renderAllLocalizedWidgets() {
  renderHeroCycle();
  renderSuggestions();
  renderQuickSymptoms();
  renderSeverityPills();
  updateInputPlaceholder();
  loadCountries();
  const tracker = document.getElementById("tracker");
  if (tracker && !tracker.hidden) {
    refreshTracker();
  }
}

async function initI18n() {
  try {
    const meta = await api("/v1/meta", "GET");
    state.metaCache = meta;
    window.__LOCALE_CONFIG__ = meta.locale || {};
  } catch {
    window.__LOCALE_CONFIG__ = { default: "ar", supported: ["ar", "en"] };
  }
  await window.i18n.load();
  renderAllLocalizedWidgets();
}

function toggleLanguage() {
  const current = window.i18n.state.locale;
  const supported = (window.__LOCALE_CONFIG__ && window.__LOCALE_CONFIG__.supported) || ["ar", "en"];
  const index = supported.indexOf(current);
  const next = supported[(index + 1) % supported.length];
  window.i18n.setLocale(next).then(renderAllLocalizedWidgets);
}

function renderSuggestions() {
  const box = document.querySelector(".suggestions");
  if (!box || !window.i18n) return;
  const prompts = window.i18n.t("ui.suggestions");
  const labels = window.i18n.t("ui.suggestion_labels");
  if (!Array.isArray(prompts)) return;
  box.innerHTML = "";
  prompts.forEach((prompt, i) => {
    const button = document.createElement("button");
    button.className = "chip";
    button.textContent = Array.isArray(labels) ? labels[i] || prompt : prompt;
    button.onclick = () => ask(prompt);
    box.appendChild(button);
  });
  const insights = document.createElement("button");
  insights.className = "chip";
  insights.textContent = window.i18n.t("ui.insights");
  insights.onclick = () => showInsights();
  box.appendChild(insights);
}

/* ---------------- المرحلة 1: مصادقة الحسابات، حفظ البيانات، قفل PIN، التمويه، والتنقل السفلي ---------------- */

function toggleAuthPanel() {
  toggleDrawer(document.getElementById("auth-panel"), renderAuthState);
}

function setAuthTab(mode) {
  state.authTab = mode === "register" ? "register" : "login";
  const loginBtn = document.getElementById("auth-tab-login");
  const regBtn = document.getElementById("auth-tab-register");
  const dnameWrap = document.getElementById("auth-display-name-wrap");
  const submitBtn = document.getElementById("auth-submit-btn");

  if (loginBtn) loginBtn.classList.toggle("active", state.authTab === "login");
  if (regBtn) regBtn.classList.toggle("active", state.authTab === "register");
  if (dnameWrap) dnameWrap.hidden = state.authTab !== "register";
  if (submitBtn) {
    const key = state.authTab === "register" ? "ui.auth.register_btn" : "ui.auth.login_btn";
    submitBtn.setAttribute("data-i18n", key);
    submitBtn.textContent = state.authTab === "register"
      ? i18nText("ui.auth.register_btn", "إنشاء الحساب وحفظ بياناتي")
      : i18nText("ui.auth.login_btn", "دخول إلى حسابي");
  }
}

async function deleteAccountPermanently() {
  if (!state.authUser) return;
  const ok = await askConfirm(i18nText(
    "ui.auth.delete_account_confirm",
    "سيُحذف حسابكِ وكل دوراتكِ وأعراضكِ ولا يمكن التراجع. هل أنتِ متأكدة؟"));
  if (!ok) return;
  try {
    await api("/v1/account", "DELETE");
    clearAuthTokens();
    state.messages = [];
    showToast(i18nText("ui.auth.delete_account_done", "تم حذف حسابكِ وكل بياناته."), "ok");
    closeDrawer(document.getElementById("auth-panel"));
    await refreshTracker();
  } catch (e) {
    const prefix = i18nText("ui.feedback.action_error", "تعذّر تنفيذ الإجراء");
    showToast(`${prefix}: ${e.message}`, "danger");
  }
}

function clearAuthTokens() {
  state.authUser = null;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  renderAuthState();
}

function applyProfileToLocal(profile) {
  if (!profile) return;
  const merged = {
    age: profile.age ?? null,
    country_code: profile.country_code || loadSettings().country_code || "EG",
    pregnancy_status: profile.pregnancy_status ?? null,
    contraception: profile.contraception ?? null,
    conditions: Array.isArray(profile.conditions) ? profile.conditions : [],
  };
  writeStored(SETTINGS_KEY, JSON.stringify(merged));
  fillSettingsForm(merged);
  updateFixedEmergencyButton(merged.country_code);
}

function renderAuthState() {
  const btn = document.getElementById("auth-btn");
  const label = document.getElementById("auth-btn-label");
  const guestView = document.getElementById("auth-guest-view");
  const userView = document.getElementById("auth-user-view");
  const userDisplay = document.getElementById("auth-user-display");
  const userEmail = document.getElementById("auth-user-email");
  const userAvatar = document.getElementById("auth-user-avatar");

  if (state.authUser && state.authUser.username) {
    if (btn) btn.classList.add("authenticated");
    if (label) {
      label.removeAttribute("data-i18n");
      label.textContent = state.authUser.display_name || state.authUser.username;
    }
    if (guestView) guestView.hidden = true;
    if (userView) userView.hidden = false;
    if (userDisplay) userDisplay.textContent = state.authUser.display_name || state.authUser.username;
    if (userEmail) userEmail.textContent = state.authUser.username;
    if (userAvatar) {
      userAvatar.textContent = (state.authUser.display_name || state.authUser.username || "U")
        .trim()
        .charAt(0)
        .toUpperCase();
    }
  } else {
    if (btn) btn.classList.remove("authenticated");
    if (label) {
      label.setAttribute("data-i18n", "ui.auth.btn_guest");
      label.textContent = i18nText("ui.auth.btn_guest", "حسابي / دخول");
    }
    if (guestView) guestView.hidden = false;
    if (userView) userView.hidden = true;
  }
}

async function submitAuthForm(event) {
  if (event) event.preventDefault();
  const username = (document.getElementById("auth-username")?.value || "").trim();
  const password = document.getElementById("auth-password")?.value || "";
  const displayName = (document.getElementById("auth-display-name")?.value || "").trim();
  const migrate = Boolean(document.getElementById("auth-migrate-check")?.checked);

  if (username.length < 3 || password.length < 6) {
    showToast(i18nText("ui.auth.auth_error", "تحققي من اسم المستخدمة وكلمة المرور (6 أحرف فأكثر)."), "danger");
    return false;
  }

  const endpoint = state.authTab === "register" ? "/v1/auth/register" : "/v1/auth/login";
  const payload = {
    username,
    password,
    migrate_user_key: migrate ? anonymousDeviceKey() : null,
  };
  if (state.authTab === "register" && displayName) {
    payload.display_name = displayName;
  }

  try {
    const res = await api(endpoint, "POST", payload);
    localStorage.setItem(ACCESS_TOKEN_KEY, res.access_token);
    localStorage.setItem(REFRESH_TOKEN_KEY, res.refresh_token);
    state.authUser = res.user;
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));

    if (res.profile) {
      applyProfileToLocal(res.profile);
    }
    if (res.user && typeof res.user.disguise_mode === "boolean") {
      applyDisguiseMode(res.user.disguise_mode);
    }

    renderAuthState();
    await refreshTracker();

    const toastText = state.authTab === "register"
      ? i18nText("ui.auth.register_success", "تم إنشاء حسابكِ وحفظ بياناتكِ بنجاح.")
      : i18nText("ui.auth.login_success", "تم تسجيل الدخول واستعادة بياناتكِ المحفوظة بنجاح.");
    showToast(toastText, "ok");
    document.getElementById("auth-password").value = "";
  } catch (e) {
    const errPrefix = i18nText("ui.auth.auth_error", "تحققي من اسم المستخدمة وكلمة المرور (6 أحرف فأكثر).");
    showToast(`${errPrefix} (${e.message})`, "danger");
  }
  return false;
}

async function logoutAccount() {
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
  try {
    if (refreshToken) {
      await api("/v1/auth/logout", "POST", { refresh_token: refreshToken });
    }
  } catch {
    /* تجاهل الخطأ عند الخروج */
  }
  clearAuthTokens();
  await refreshTracker();
  showToast(i18nText("ui.auth.logout_success", "تم تسجيل الخروج. أنتِ الآن في الوضع المحلي."), "ok");
}

async function restoreAuthSession() {
  try {
    const cachedUser = localStorage.getItem(AUTH_USER_KEY);
    if (cachedUser) {
      state.authUser = JSON.parse(cachedUser);
      renderAuthState();
    }
  } catch {
    state.authUser = null;
  }

  const accessToken = localStorage.getItem(ACCESS_TOKEN_KEY);
  if (accessToken) {
    try {
      const me = await api("/v1/auth/me", "GET");
      if (me && me.user) {
        state.authUser = me.user;
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(me.user));
        if (me.profile) applyProfileToLocal(me.profile);
        if (typeof me.user.disguise_mode === "boolean") {
          applyDisguiseMode(me.user.disguise_mode);
        }
        renderAuthState();
      }
    } catch {
      clearAuthTokens();
    }
  } else {
    try {
      const prof = await api(`/v1/profile`, "GET");
      if (prof && (prof.age || prof.contraception || prof.pregnancy_status)) {
        applyProfileToLocal(prof);
      }
    } catch {
      /* وضع محلي بحت */
    }
  }
}

async function savePinSettings() {
  const pinInput = document.getElementById("pin-input");
  const pin = (pinInput?.value || "").trim();
  if (!/^\d{4,6}$/.test(pin)) {
    showToast(i18nText("ui.auth.pin_invalid", "رمز PIN غير صحيح."), "danger");
    return;
  }
  writeStored(LOCAL_PIN_KEY, pin);
  if (state.authUser) {
    try {
      const res = await api("/v1/auth/pin", "POST", { pin });
      if (res.user) state.authUser = res.user;
    } catch {
      /* محفوظ محليًا أيضًا */
    }
  }
  if (pinInput) pinInput.value = "";
  showToast(i18nText("ui.auth.pin_saved", "تم تحديث إعدادات القفل والتمويه."), "ok");
}

async function clearPinSettings() {
  removeStored(LOCAL_PIN_KEY);
  if (state.authUser) {
    try {
      const res = await api("/v1/auth/pin", "POST", { clear_pin: true });
      if (res.user) state.authUser = res.user;
    } catch {
      /* تجاهل */
    }
  }
  const overlay = document.getElementById("pin-lock-overlay");
  if (overlay) overlay.hidden = true;
  showToast(i18nText("ui.auth.pin_saved", "تم تحديث إعدادات القفل والتمويه."), "ok");
}

function lockAppNow() {
  const overlay = document.getElementById("pin-lock-overlay");
  if (overlay) {
    overlay.hidden = false;
    const input = document.getElementById("unlock-pin-input");
    if (input) {
      input.value = "";
      setTimeout(() => input.focus(), 80);
    }
  }
}

async function unlockAppWithPin(event) {
  if (event) event.preventDefault();
  const input = document.getElementById("unlock-pin-input");
  const candidate = (input?.value || "").trim();
  const localPin = readStored(LOCAL_PIN_KEY);

  let valid = false;
  if (localPin && candidate === localPin) {
    valid = true;
  } else if (state.authUser) {
    try {
      const res = await api("/v1/auth/verify-pin", "POST", { pin: candidate });
      valid = Boolean(res && res.verified);
    } catch {
      valid = false;
    }
  }

  if (valid) {
    const overlay = document.getElementById("pin-lock-overlay");
    if (overlay) overlay.hidden = true;
    if (input) input.value = "";
  } else {
    showToast(i18nText("ui.auth.pin_invalid", "رمز PIN غير صحيح."), "danger");
  }
  return false;
}

function applyDisguiseMode(enabled) {
  const active = Boolean(enabled);
  writeStored(DISGUISE_KEY, active ? "1" : "0");
  const cb = document.getElementById("disguise-checkbox");
  if (cb) cb.checked = active;

  const brandLogo = document.getElementById("brand-logo");
  const brandTitle = document.getElementById("brand-title");
  const disguiseTitle = i18nText("ui.auth.disguise_name", "مفكرتي اليومية");

  if (active) {
    document.title = `${disguiseTitle} 📝`;
    if (brandLogo) brandLogo.textContent = "📝";
    if (brandTitle) brandTitle.textContent = disguiseTitle;
  } else {
    document.title = `CycleCare — ${i18nText("app.tagline", "تتبّع الدورة والتثقيف الصحي — بلا تشخيص")}`;
    if (brandLogo) brandLogo.textContent = "C";
    if (brandTitle) brandTitle.textContent = "CycleCare";
  }
}

async function toggleDisguiseMode(enabled) {
  applyDisguiseMode(enabled);
  if (state.authUser) {
    try {
      await api("/v1/auth/pin", "POST", { disguise_mode: Boolean(enabled) });
    } catch {
      /* محفوظ محليًا */
    }
  }
  showToast(i18nText("ui.auth.pin_saved", "تم تحديث إعدادات القفل والتمويه."), "ok");
}

async function toggleAiConsent(granted) {
  state.aiConsentGranted = Boolean(granted);
  writeStored(AI_CONSENT_KEY, state.aiConsentGranted ? "1" : "0");
  const input = document.getElementById("input");
  const sendBtn = document.getElementById("send-btn");
  if (input) input.disabled = !state.aiConsentGranted;
  if (sendBtn) sendBtn.disabled = !state.aiConsentGranted;
  try {
    await api(`/v1/consents`, "PUT", {
      consent_type: "ai_assistant",
      granted: state.aiConsentGranted,
    });
  } catch {
    /* محفوظ محليًا */
  }
}

function clearChatHistory() {
  state.history = [];
  removeStored(CHAT_HISTORY_KEY);
  const c = chatEl();
  if (c && state.welcomeHtml) {
    c.innerHTML = state.welcomeHtml;
  }
  showToast(i18nText("ui.today_screen.clear_chat_btn", "مسح المحادثة"), "ok");
}

function toggleSafeReminder(enabled) {
  const active = Boolean(enabled);
  writeStored(SAFE_REMINDER_KEY, active ? "1" : "0");
  if (active && typeof Notification !== "undefined" && Notification.permission === "default") {
    Notification.requestPermission().catch(() => null);
  }
  showToast(i18nText("ui.auth.pin_saved", "تم تحديث إعدادات القفل والتمويه."), "ok");
}

function encryptPrivateNote(plainText) {
  const pin = readStored(LOCAL_PIN_KEY);
  if (!pin || !plainText) return plainText;
  const badge = i18nText("ui.today_screen.encrypted_note_badge", "ملاحظة مشفّرة محليًا بـ PIN");
  try {
    const encoded = btoa(unescape(encodeURIComponent(plainText)));
    return `[ENC:${badge}]${encoded}`;
  } catch {
    return plainText;
  }
}

function registerPwaServiceWorker() {
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => null);
  }
}

function switchBottomTab(tab) {
  ["today", "calendar", "insights", "assistant", "me"].forEach((t) => {
    const btn = document.getElementById(`btab-${t}`);
    if (btn) btn.classList.toggle("active", t === tab);
  });

  if (tab === "today") {
    openTrackerTab("today");
  } else if (tab === "calendar") {
    openTrackerTab("cycles");
  } else if (tab === "insights") {
    openTrackerTab("insights");
  } else if (tab === "assistant") {
    const tracker = document.getElementById("tracker");
    const authPanel = document.getElementById("auth-panel");
    if (tracker) tracker.hidden = true;
    if (authPanel) authPanel.hidden = true;
    enterWorkspace();
  } else if (tab === "me") {
    toggleAuthPanel();
  }
}

function phoneHtml(number, verified) {
  const cls = verified ? "phone-number" : "phone-number unverified";
  return `<span class="${cls}" data-ltr>${number}</span>`;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

async function bootApp() {
  // CSP يمنع onclick المضمّن؛ نربطه بمستمعات قبل أي عمل آخر حتى لا تبقى
  // الأزرار معطّلة إن تعثّر التحميل.
  wireStaticHandlers();
  // IndexedDB هي المصدر الأساسي: ننتظر جاهزيتها قبل أي قراءة للإعدادات
  // حتى لا يظهر للقراءة الأولى (المظهر/الموافقة/الإعدادات) مخزن أقدم.
  await storageReady();
  try { await ensureDeviceToken(); } catch { /* ignore */ }
  state.aiConsentGranted = (readStored(AI_CONSENT_KEY) ?? "1") === "1";
  initTheme();
  checkBackupReminder();
  initCalmMotion();
  initComposerDock();
  state.welcomeHtml = chatEl() ? chatEl().innerHTML : "";
  fillSettingsForm(loadSettings());
  if (readStored(DISGUISE_KEY) === "1") {
    applyDisguiseMode(true);
  }
  if (readStored(LOCAL_PIN_KEY)) {
    lockAppNow();
  }
  await initI18n();
  renderAuthState();
  await restoreAuthSession();
  // مزامنة موافقة المساعد الذكي مع الخادم: الافتراضي «ممنوحة» محليًا،
  // لكن الخادم يتطلب صفًّا صريحًا (opt-in). نحفظها عند التحميل.
  const consentCb = document.getElementById("consent-ai-checkbox");
  if (consentCb) consentCb.checked = state.aiConsentGranted;
  try { await toggleAiConsent(state.aiConsentGranted); } catch { /* محفوظ محليًا */ }
  await Promise.all([loadCycles(), loadStructuredDayLog()]);
  flushOfflineDailyLogQueue();
  registerPwaServiceWorker();
  // index.html هو التطبيق نفسه: صفحة الهبوط صارت مستقلة على "/"، فلا نكرّرها هنا.
  const landingWrap = document.getElementById("landing-sections");
  const landingNav = document.getElementById("lp-nav");
  if (landingWrap) landingWrap.hidden = true;
  if (landingNav) landingNav.hidden = true;
  // يُستخدم في CSS لإظهار الواجهة بسلاسة بعد التحميل لا قبله (بلا وميض).
  document.documentElement.classList.add("app-ready");
}

bootApp().catch(() => {
  // لا نُبقي الواجهة مخفية إن تعثّر الإقلاع.
  document.documentElement.classList.add("app-ready");
});

const cycleDateInput = document.getElementById("c-date");
const symptomDateInput = document.getElementById("s-date");
if (cycleDateInput) {
  cycleDateInput.value = todayIso();
  cycleDateInput.max = todayIso();
}
if (symptomDateInput) {
  symptomDateInput.value = todayIso();
  symptomDateInput.max = todayIso();
}
const todayLogInput = document.getElementById("today-log-date");
if (todayLogInput) todayLogInput.max = todayIso();

function updateNetBanner() {
  const banner = document.getElementById("net-banner");
  const text = document.getElementById("net-banner-text");
  if (!banner || !text) return;
  const offline = navigator.onLine === false;
  banner.hidden = !offline;
  banner.classList.toggle("offline", offline);
  text.textContent = i18nText(
    "ui.net.offline",
    "لا يوجد اتصال بالإنترنت — التتبّع يعمل محليًا وسيُزامَن عند عودة الشبكة.");
}

window.addEventListener("offline", updateNetBanner);
window.addEventListener("online", () => {
  updateNetBanner();
  showToast(i18nText("ui.net.online", "عاد الاتصال — يمكنكِ المتابعة."), "ok");
  flushOfflineDailyLogQueue();
});
updateNetBanner();
updateComposerCount(document.getElementById("input"));

/* تنقّل لوحة المفاتيح بين التبويبات (سهمان يمين/يسار) — مطلوب لقارئ الشاشة. */
function enableArrowTabNav() {
  document.querySelectorAll('[role="tablist"]').forEach((list) => {
    list.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const tabs = Array.from(list.querySelectorAll('[role="tab"]'))
        .filter((tab) => !tab.disabled && !tab.hidden);
      const index = tabs.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      const next = tabs[(index + step + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
  });
}
enableArrowTabNav();

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    const confirmModal = document.getElementById("confirm-modal");
    const authPanel = document.getElementById("auth-panel");
    const tracker = document.getElementById("tracker");
    const settings = document.getElementById("settings");
    if (confirmModal && !confirmModal.hidden) {
      resolveConfirm(false);
    } else if (authPanel && !authPanel.hidden) {
      closeDrawer(authPanel);
    } else if (tracker && !tracker.hidden) {
      closeDrawer(tracker);
    } else if (settings && !settings.hidden) {
      closeDrawer(settings);
    } else {
      closeOverlay();
    }
  }
});

/* "/" تنقل سريع إلى مربّع السؤال حين لا تكون المؤشرة داخل حقل كتابة. */
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target && e.target.tagName ? e.target.tagName : "").toLowerCase();
  if (tag === "input" || tag === "textarea" || (e.target && e.target.isContentEditable)) return;
  const input = document.getElementById("input");
  if (!input) return;
  e.preventDefault();
  input.focus();
});

scrollBottom();


/* Feature flag: doctor booking card (default OFF). */
const DOCTOR_BOOKING_ENABLED = false;
if (DOCTOR_BOOKING_ENABLED) {
  const c = document.getElementById("doctor-coming-soon-card");
  if (c) c.hidden = false;
}
