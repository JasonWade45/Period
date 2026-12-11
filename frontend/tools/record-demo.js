/**
 * تسجيل فيديو تجريبي للتطبيق (landing + tracker + insights + chat).
 *
 * التشغيل (خادم يعمل على DEMO_URL):
 *   node tools/record-demo.js
 * المخرجات: media/demo.webm و media/demo.mp4 (إن توفر ffmpeg) و media/demo-poster.jpg
 */
"use strict";

const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const BASE = process.env.DEMO_URL || "http://127.0.0.1:8114";
const OUT_DIR = path.resolve(__dirname, "..", "media");
const RAW_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cyclecare-demo-"));
const VIEW = { width: 1280, height: 800 };

const wait = (page, ms) => page.waitForTimeout(ms);

async function caption(page, text) {
  await page.evaluate((t) => {
    let bar = document.getElementById("__demo_caption");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "__demo_caption";
      bar.style.cssText = [
        "position:fixed", "left:50%", "top:88px", "transform:translateX(-50%)",
        "z-index:2147483647", "max-width:80%", "padding:12px 22px",
        "border-radius:999px", "background:rgba(16,10,18,.9)",
        "border:1px solid rgba(239,95,139,.55)", "color:#fff",
        "font:500 17px/1.5 Tajawal,system-ui,sans-serif",
        "direction:rtl", "text-align:right", "box-shadow:0 14px 40px rgba(0,0,0,.55)",
        "transition:opacity .25s", "pointer-events:none",
      ].join(";");
      document.body.appendChild(bar);
    }
    bar.style.opacity = "0";
    setTimeout(() => { bar.textContent = t; bar.style.opacity = "1"; }, 160);
  }, text);
}

async function smoothScroll(page, y, ms = 700) {
  await page.evaluate(({ y, ms }) => {
    const start = window.scrollY;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      window.scrollTo(0, start + (y - start) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, { y, ms });
  await wait(page, ms + 120);
}

async function clickIfVisible(page, selector, timeout = 4000) {
  const loc = page.locator(selector).first();
  try {
    await loc.waitFor({ state: "visible", timeout });
    await loc.click({ timeout });
    return true;
  } catch {
    return false;
  }
}

function findFfmpeg() {
  // نُفضّل ffmpeg المثبّت في النظام لأنه يحتوي libx264 (نسخة Playwright مجردة).
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return "ffmpeg";
  } catch { /* جرّب نسخة Playwright */ }
  const root = path.join(os.homedir(), "AppData", "Local", "ms-playwright");
  try {
    for (const dir of fs.readdirSync(root)) {
      if (!dir.startsWith("ffmpeg")) continue;
      for (const f of fs.readdirSync(path.join(root, dir))) {
        if (f.toLowerCase().endsWith(".exe") && f.includes("ffmpeg")) {
          return path.join(root, dir, f);
        }
      }
    }
  } catch { /* بلا ffmpeg */ }
  return null;
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    args: ["--force-device-scale-factor=1", "--disable-lcd-text"],
  });
  const context = await browser.newContext({
    viewport: VIEW,
    locale: "ar-EG",
    colorScheme: "dark",
    recordVideo: { dir: RAW_DIR, size: VIEW },
  });
  const page = await context.newPage();
  const started = Date.now();

  // حساب تجريبي + بيانات دورات، حتى يبدو الفيديو واقعيًا.
  let session = null;
  try {
    const user = { username: "demo_showcase", password: "demo-pass-2026" };
    let res = await fetch(`${BASE}/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...user, display_name: "تجربة" }),
    });
    if (!res.ok) {
      res = await fetch(`${BASE}/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(user),
      });
    }
    session = await res.json();
    const auth = { Authorization: `Bearer ${session.access_token}`, "X-User-Token": session.access_token };
    const today = new Date();
    for (let i = 4; i >= 0; i -= 1) {
      const d = new Date(today.getTime() - i * 28 * 86400000);
      await fetch(`${BASE}/v1/cycles`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ start_date: d.toISOString().slice(0, 10), length_days: 5 }),
      });
    }
    await context.addInitScript((s) => {
      localStorage.setItem("cyclecare.access_token", s.access_token);
      localStorage.setItem("cyclecare.refresh_token", s.refresh_token);
      localStorage.setItem("cyclecare.auth_user", JSON.stringify(s.user));
    }, { access_token: session.access_token, refresh_token: session.refresh_token, user: session.user });
    console.log("demo account ready");
  } catch (e) {
    console.error("seed failed:", e.message);
  }

  try {
    // 1) صفحة الهبوط
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await caption(page, "CycleCare — رفيقتكِ لصحة الدورة الشهرية");
    await wait(page, 2200);
    await smoothScroll(page, 780);
    await caption(page, "مزايا واضحة: تتبّع، رؤى، ومساعد تثقيفي");
    await wait(page, 2000);

    // 2) التطبيق: تسجيل دورة
    await page.goto(`${BASE}/index.html`, { waitUntil: "networkidle" });
    await page.waitForSelector("html.app-ready", { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await wait(page, 1500);
    await caption(page, "التطبيق: نبدأ من يومكِ الحالي");
    await wait(page, 1200);

    await clickIfVisible(page, "#menu-btn");
    await wait(page, 400);
    await clickIfVisible(page, "#tracker-btn");
    await wait(page, 1600);
    await clickIfVisible(page, "#js-skipallinitialonboarding-24", 1500);
    await wait(page, 600);

    await caption(page, "تسجيل الدورة بخطوات بسيطة");
    await clickIfVisible(page, "#tab-cycles");
    await wait(page, 2400);

    // 3) الأعراض
    await caption(page, "سجّلي أعراضكِ في ثوانٍ");
    await clickIfVisible(page, "#tab-symptoms");
    await wait(page, 2400);

    // 4) الرؤى
    await caption(page, "رؤى بسيطة عن انتظام الدورة والأعراض");
    await clickIfVisible(page, "#tab-insights");
    await wait(page, 2600);

    // إغلاق لوحة التتبع
    await page.keyboard.press("Escape");
    await wait(page, 1200);

    // 5) المساعد
    await caption(page, "اسألي المساعد، والرد من مصادر طبية موثوقة");
    const input = page.locator("#input");
    if (await input.count()) {
      await input.scrollIntoViewIfNeeded();
      await input.click();
      await input.type("عندي نزيف غزير جدًا ودوخة", { delay: 40 });
      await wait(page, 600);
      await clickIfVisible(page, "#send-btn");
      await page.waitForTimeout(1500);
      // ننتظر انتهاء "جارٍ تحضير الرد" حتى يظهر رد المساعد في الفيديو.
      await page.waitForFunction(() => {
        const t = document.getElementById("typing");
        return t && t.hidden === true;
      }, { timeout: 45000 }).catch(() => {});
      await wait(page, 2500);
      const overlay = page.locator("#js-closeoverlay-53");
      if (await overlay.isVisible().catch(() => false)) {
        await caption(page, "علامة خطر = رسالة عاجلة فورية برقم الطوارئ");
        await wait(page, 2600);
        await clickIfVisible(page, "#js-closeoverlay-53");
        await wait(page, 900);
      }
      await page.screenshot({ path: path.join(os.tmpdir(), "demo-chat.png") }).catch(() => {});
    }

    // 6) الخصوصية
    await caption(page, "خصوصية كاملة: قفل بـ PIN ووضع تمويه");
    await clickIfVisible(page, "#menu-btn");
    await wait(page, 400);
    await clickIfVisible(page, "#auth-btn");
    await wait(page, 2800);
    await caption(page, "كل ده في تطبيق واحد — ابدئي من صفحة التسجيل");
    await wait(page, 2000);
  } catch (err) {
    console.error("demo-record error:", err.message);
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();
    const raw = video ? await video.path() : null;
    const target = path.join(OUT_DIR, "demo.webm");
    if (raw && fs.existsSync(raw)) {
      fs.copyFileSync(raw, target);
      console.log("webm:", target);
      const ffmpeg = findFfmpeg();
      if (ffmpeg) {
        const mp4 = path.join(OUT_DIR, "demo.mp4");
        try {
          execFileSync(ffmpeg, [
            "-y", "-i", target,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "24",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4,
          ], { stdio: "ignore" });
          console.log("mp4:", mp4);
        } catch (e) {
          console.error("ffmpeg failed:", e.message);
        }
      } else {
        console.log("ffmpeg not found; webm only");
      }
    } else {
      console.error("no video produced");
    }
    fs.rmSync(RAW_DIR, { recursive: true, force: true });
    console.log("elapsed_ms:", Date.now() - started);
  }
})();
