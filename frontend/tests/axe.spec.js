/**
 * فحص إمكانية الوصول (WCAG 2.1 AA) — بند 26.
 * يتطلب: npm i -D @axe-core/playwright
 * يُشغَّل: npx playwright test tests/axe.spec.js
 *
 * يُفحص الثيمان الفاتح والغامق، لأن ألوان الثيم الغامق توكنز مستقلة تمامًا.
 */
const { test, expect } = require("@playwright/test");
const { openApp } = require("./fixtures");

let AxeBuilder;
try {
  AxeBuilder = require("@axe-core/playwright").default;
} catch (e) {
  AxeBuilder = null;
}

for (const theme of ["light", "dark"]) {
  test(`accessibility (${theme}): no critical/serious violations`, async ({ page }) => {
    test.skip(!AxeBuilder, "axe-core not installed");
    await openApp(page, { colorScheme: theme });
    // نتأكد أن الثيم المطلوب فعلًا مطبَّق قبل الفحص.
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const serious = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious");
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  });

  test(`accessibility (${theme}): tracker drawer`, async ({ page }) => {
    test.skip(!AxeBuilder, "axe-core not installed");
    await openApp(page, { colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    // الدرج مخفي عند الإقلاع (وزرّه داخل قائمة الهيدر)، فلا يفحصه axe إلا بعد فتحه.
    await page.locator("#menu-btn").click();
    await page.locator("#tracker-btn").click();
    await expect(page.locator("#tracker")).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const serious = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious");
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  });
}
