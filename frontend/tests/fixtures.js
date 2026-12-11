/**
 * تهيئة مشتركة لاختبارات المتصفح: بيانات ثابتة + ساعة ثابتة.
 *
 * الهدف أن تعطي الصفحة نفس المخرجات تمامًا على أي جهاز/نظام (Windows محلي أو
 * Linux في CI): لا بيانات من قاعدة حقيقية، ولا تواريخ تعتمد على «اليوم»، ولا
 * اتصال بخادم API. لذلك تُعترض كل مسارات /v1/** وتُعاد ردود ثابتة.
 */
const BASE = process.env.BASE_URL || "http://127.0.0.1:8113";

// تاريخ ثابت (منتصف مارس) حتى لا تتغيّر التواريخ/الأرقام بين تشغيلين.
const FIXED_TIME = new Date("2026-03-15T09:00:00Z");

const EMPTY_QUESTIONS = {
  daily_core: [],
  bleeding_questions: [],
  non_bleeding_questions: [],
  lifestyle_questions: [],
  symptom_catalog: [],
  onboarding_initial: [],
};

// رد طوارئ ثابت لمسار المحادثة: الاختبار يتحقق من عزل الرقم، لا من الخادم.
const EMERGENCY_REPLY = {
  emergency: true,
  crisis: false,
  answer: "دي علامة خطر. اطلبي مساعدة فورية على 123 أو روحي أقرب طوارئ.",
  emergency_payload: { number: "123" },
  sources: [],
};

const ROUTES = [
  [/^\/v1\/chat$/, () => EMERGENCY_REPLY],
  [/^\/v1\/cycles$/, () => []],
  [/^\/v1\/daily-logs$/, () => []],
  [/^\/v1\/questions$/, () => EMPTY_QUESTIONS],
  [/^\/v1\/predictions$/, () => ({ status: "insufficient_data" })],
  [/^\/v1\/meta$/, () => ({ countries: [], default_country: "EG", emergency_number: "123" })],
  [/^\/v1\/library$/, () => ({ items: [] })],
  [/^\/v1\/profile$/, () => ({})],
];

async function stubApi(page) {
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    // جلسة غير مسجّلة: الحالة الثابتة التي تبدأ منها الاختبارات.
    if (/^\/v1\/auth\/(me|refresh)$/.test(url.pathname)) {
      return json({ detail: "unauthorized" }, 401);
    }
    for (const [pattern, body] of ROUTES) {
      if (pattern.test(url.pathname)) return json(body());
    }
    // أي مسار آخر (موافقات، تعديلات) ينجح بلا تأثير على العرض.
    return json({ ok: true });
  });
}

/**
 * يفتح التطبيق على حالة ثابتة معروفة ويانتظر اكتمال الإقلاع والخطوط.
 * @param {import("@playwright/test").Page} page
 * @param {{ colorScheme?: "light" | "dark" }} [options]
 */
async function openApp(page, options = {}) {
  const colorScheme = options.colorScheme || "light";
  await page.clock.install({ time: FIXED_TIME });
  await stubApi(page);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme });
  // "/" صارت صفحة الهبوط؛ التطبيق نفسه على /index.html.
  await page.goto(`${BASE}/index.html`, { waitUntil: "networkidle" });
  await page.waitForSelector("html.app-ready", { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
}

module.exports = { BASE, FIXED_TIME, openApp, stubApi };
