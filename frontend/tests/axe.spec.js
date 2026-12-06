/**
 * فحص إمكانية الوصول (WCAG 2.1 AA) — بند 26.
 * يتطلب: npm i -D @axe-core/playwright
 * يُشغَّل: npx playwright test tests/axe.spec.js
 */
const { test, expect } = require("@playwright/test");

let AxeBuilder;
try {
  AxeBuilder = require("@axe-core/playwright").default;
} catch (e) {
  AxeBuilder = null;
}

const BASE = process.env.BASE_URL || "http://127.0.0.1:8113";

test("accessibility: no critical/serious violations", async ({ page }) => {
  test.skip(!AxeBuilder, "axe-core not installed");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(BASE, { waitUntil: "networkidle" });
  // ننتظر اكتمال الإقلاع (app-ready) حتى نفحص الحالة النهائية لا لحظة التحميل.
  await page.waitForSelector("html.app-ready", { timeout: 15000 });
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});
