/**
 * قائمة انتظار المزامنة (Offline Sync Queue) — queue + retry.
 * يحتفظ بالعمليات في ذاكرة التشغيل ويعيد المحاولة عند عودة الشبكة؛
 * لا يُحفظ على القرص بعد (يحتاج جدولًا في encryptedDb للاستمرار بين الجلسات).
 */
export interface QueuedOp {
  id: string;
  kind: "cycle" | "symptom" | "daily_log";
  payload: Record<string, unknown>;
  attempts: number;
  createdAt: string;
}

const MAX_ATTEMPTS = 5;
const queue: QueuedOp[] = [];

export function enqueue(op: Omit<QueuedOp, "attempts" | "createdAt">): void {
  queue.push({
    ...op,
    attempts: 0,
    createdAt: new Date().toISOString(),
  });
}

export function pendingCount(): number {
  return queue.length;
}

export async function flushQueue(
  sender: (op: QueuedOp) => Promise<boolean>
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const remaining: QueuedOp[] = [];
  for (const op of queue) {
    if (op.attempts >= MAX_ATTEMPTS) {
      failed++;
      continue;
    }
    op.attempts++;
    try {
      const ok = await sender(op);
      if (ok) {
        sent++;
      } else {
        remaining.push(op);
        failed++;
      }
    } catch {
      remaining.push(op);
      failed++;
    }
  }
  queue.length = 0;
  queue.push(...remaining);
  return { sent, failed };
}

export function clearQueue(): void {
  queue.length = 0;
}
