/**
 * فحص إمكانية الوصول (WCAG 2.1 AA) — بند 26.
 * يتطلب: npm i -D @axe-core/playwright
 * يُشغَّل: npx playwright test tests/axe.spec.js
 *
 * يُفحص الثيمان الفاتح والغامق، لأن ألوان الثيم الغامق توكنز مستقلة تمامًا.
 * الدرجات (التتبع/الإعدادات/الحساب) مخفية عند الإقلاع، فلا يفحصها axe
 * إلا بعد فتحها، hence one case per drawer per theme.
 */
const { test, expect } = require("@playwright/test");
const { openApp } = require("./fixtures");

let AxeBuilder;
try {
  AxeBuilder = require("@axe-core/playwright").default;
} catch (e) {
  AxeBuilder = null;
}

const drawers = [
  { name: "tracker", open: async (page) => {
      await page.locator("#menu-btn").click();
      await page.locator("#tracker-btn").click();
      await expect(page.locator("#tracker")).toBeVisible();
    } },
  { name: "settings", open: async (page) => {
      await page.locator("#menu-btn").click();
      await page.locator("#settings-btn").click();
      await expect(page.locator("#settings")).toBeVisible();
    } },
  { name: "auth-panel", open: async (page) => {
      await page.locator("#menu-btn").click();
      await page.locator("#auth-btn").click();
      await expect(page.locator("#auth-panel")).toBeVisible();
    } },
];

for (const theme of ["light", "dark"]) {
  test(`accessibility (${theme}): no critical/serious violations`, async ({ page }) => {
    test.skip(!AxeBuilder, "axe-core not installed");
    await openApp(page, { colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const serious = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious");
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  });

  for (const drawer of drawers) {
    test(`accessibility (${theme}): ${drawer.name} drawer`, async ({ page }) => {
      test.skip(!AxeBuilder, "axe-core not installed");
      await openApp(page, { colorScheme: theme });
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await drawer.open(page);

      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const serious = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious");
      expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
    });
  }
}