/**
 * اختبار لقطات RTL — يُشغَّل بمتصفح حقيقي:
 *
 *   cd frontend && npm ci && npx playwright install chromium
 *   npx playwright test tests/rtl.spec.js
 *
 * إن تغيّرت الواجهة عن قصد وأردت تحديث اللقطات المرجعية:
 *   npm run test:e2e:update
 *
 * البيانات ثابتة عبر `tests/fixtures.js` (اعتراض /v1/** + ساعة ثابتة)، فالنتائج
 * نفسها على Windows محليًا وعلى Linux في CI.
 *
 * يغطي: اتجاه الصفحة، موضع الفقاعات، عزل رقم الطوارئ، عدم انعكاس الأيقونات
 * غير الاتجاهية، والتباعد العمودي للنص العربي.
 */
const { test, expect } = require("@playwright/test");
const { BASE, openApp } = require("./fixtures");

test("الصفحة الرئيسية صفحة هبوط، والتطبيق على /index.html", async ({ page }) => {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await expect(page).toHaveTitle(/CycleCare/);
  await expect(page.locator("a.btn-primary[href='/signup.html']").first()).toBeVisible();
  await expect(page.locator("#chat-form")).toHaveCount(0);

  await page.goto(`${BASE}/index.html`, { waitUntil: "networkidle" });
  await page.waitForSelector("html.app-ready", { timeout: 15000 });
  await expect(page.locator("#chat-form")).toBeVisible();
  // لا نكرّر صفحة الهبوط داخل التطبيق.
  await expect(page.locator("#landing-sections")).toBeHidden();
});

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test("العربية افتراضيًا واتجاه الصفحة RTL", async ({ page }) => {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", /^ar/);
});

test("لقطة كاملة للواجهة العربية", async ({ page }) => {
  await expect(page).toHaveScreenshot("home-ar.png", { fullPage: true, timeout: 15000 });
});

test("تبديل اللغة يغيّر الاتجاه والنصوص", async ({ page }) => {
  // زر اللغة أصبح داخل قائمة الهيدر (top-menu)، فنفتحها أولًا.
  await page.click("#menu-btn");
  await page.click("#lang-btn");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("#mode-chat")).toHaveText("Chat");
  await expect(page).toHaveScreenshot("home-en.png", { fullPage: true, timeout: 15000 });
});

test("لقطة رسالة طوارئ: الرقم لا ينعكس", async ({ page }) => {
  await page.fill("#input", "عندي نزيف غزير وبغير فوطه كل ساعه");
  await page.click("#send-btn");
  await expect(page.locator("#overlay")).toBeVisible();

  const phone = page.locator("#overlay .phone-number").first();
  await expect(phone).toBeVisible();
  // العزل الاتجاهي هو ما يمنع قلب الرقم داخل جملة عربية
  const bidi = await phone.evaluate((el) => getComputedStyle(el).direction);
  expect(bidi).toBe("ltr");
  await expect(page).toHaveScreenshot("emergency-ar.png");
});

test("الأيقونات غير الاتجاهية لا تُقلب", async ({ page }) => {
  const transform = await page.locator("#settings-btn").evaluate(
    (el) => getComputedStyle(el).transform);
  expect(transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)").toBeTruthy();
});

test("ارتفاع السطر للنص العربي لا يقل عن 1.6", async ({ page }) => {
  const ratio = await page.locator("body").evaluate((el) => {
    const style = getComputedStyle(el);
    return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
  });
  expect(ratio).toBeGreaterThanOrEqual(1.6);
});

test("لا تباعد أحرف في النص العربي", async ({ page }) => {
  const spacing = await page.locator("body").evaluate(
    (el) => getComputedStyle(el).letterSpacing);
  expect(["normal", "0px"]).toContain(spacing);
});
