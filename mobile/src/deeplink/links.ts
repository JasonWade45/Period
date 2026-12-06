/**
 * Deep Linking — تذكيرات الدورة (cycle reminders).
 * يتعامل مع روابط cyclecare://reminder/... ويوجّه إلى التبويب المناسب.
 */
import { Linking } from "react-native";

export type DeepLinkTarget = "today" | "calendar" | "insights" | "assistant" | "me";

const ROUTES: Array<[string, DeepLinkTarget]> = [
  ["reminder", "today"],
  ["today", "today"],
  ["calendar", "calendar"],
  ["insights", "insights"],
  ["assistant", "assistant"],
  ["settings", "me"],
  ["me", "me"],
];

export function parseDeepLink(url: string): DeepLinkTarget | null {
  if (!url) return null;
  // نقارن مقاطع المسار كاملة: البحث النصّي الحر كان يجعل أي رابط يحتوي
  // "me" (مثل cyclecare://something) يفتح تبويب «me» بالخطأ.
  const path = url.split("#")[0].split("?")[0].replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const segments = path.toLowerCase().split("/").filter(Boolean);
  const host = segments.length ? segments[0] : "";
  const candidates = host === "cyclecare" || host === "app" ? segments.slice(1) : segments;
  for (const segment of candidates) {
    const match = ROUTES.find(([name]) => name === segment);
    if (match) return match[1];
  }
  return null;
}

export function subscribeDeepLinks(handler: (target: DeepLinkTarget) => void): () => void {
  const sub = Linking.addEventListener("url", (e) => {
    const t = parseDeepLink(e.url);
    if (t) handler(t);
  });
  // cold start
  Linking.getInitialURL().then((u) => {
    if (u) {
      const t = parseDeepLink(u);
      if (t) handler(t);
    }
  });
  return () => sub.remove();
}
