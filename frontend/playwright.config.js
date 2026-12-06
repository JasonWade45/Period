/**
 * إعداد Playwright لاختبارات الواجهة (RTL + axe).
 *
 * قاعدة أسماء اللقطات المرجعية أُزيل منها `{platform}` افتراضيًا حتى تُقرأ نفس
 * الملفات على Linux (CI) وWindows (تطوير محلي) بدل `home-ar-win32.png` /
 * `home-ar-linux.png`. حجم العرض مثبّت حتى لا تتغيّر أبعاد اللقطات، وهامش
 * diff صغير يستوعب فرق تنعيم الخطوط بين الأنظمة.
 *
 * التشغيل: cd frontend && npx playwright test  (يتطلب خادمًا على BASE_URL)
 */
const { defineConfig } = require("@playwright/test");

const BASE = process.env.BASE_URL || "http://127.0.0.1:8113";

module.exports = defineConfig({
  testDir: "./tests",
  reporter: [["list"]],
  use: {
    baseURL: BASE,
    viewport: { width: 1280, height: 900 },
    colorScheme: "light",
  },
  expect: {
    toHaveScreenshot: {
      // فرق بسيط لتنعيم الخطوط بين Windows وLinux؛ لا يخفي تغييرات حقيقية.
      maxDiffPixelRatio: 0.005,
      animations: "disabled",
    },
  },
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{ext}",
});
