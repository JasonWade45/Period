/**
 * قائمة انتظار المزامنة (Offline Sync Queue) — queue + retry.
 * تُحفظ العمليات في encryptedDb (جدول sync_queue) للا الاستمرارية بين الجلسات،
 * ويعاد المحاولة عند عودة الشبكة. السجل (attempts) يُحدَّث على القرص.
 */
import { localDb, type LocalSyncOpRow } from "../storage/encryptedDb";

export interface QueuedOp {
  id: string;
  kind: "cycle" | "symptom" | "daily_log";
  payload: Record<string, unknown>;
  attempts: number;
  createdAt: string;
}

const MAX_ATTEMPTS = 5;

function rowToOp(row: LocalSyncOpRow): QueuedOp {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    kind: row.kind as QueuedOp["kind"],
    payload,
    attempts: row.attempts,
    createdAt: row.created_at,
  };
}

export async function enqueue(op: Omit<QueuedOp, "attempts" | "createdAt">): Promise<void> {
  await localDb.enqueueSyncOp(op.id, op.kind, op.payload);
}

export async function pendingCount(): Promise<number> {
  const rows = await localDb.listSyncQueue();
  return rows.length;
}

export async function listQueue(): Promise<QueuedOp[]> {
  const rows = await localDb.listSyncQueue();
  return rows.map(rowToOp);
}

export async function flushQueue(
  sender: (op: QueuedOp) => Promise<boolean>
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const ops = await listQueue();
  for (const op of ops) {
    if (op.attempts >= MAX_ATTEMPTS) {
      failed++;
      await localDb.removeSyncOp(op.id);
      continue;
    }
    op.attempts++;
    await localDb.incrementSyncOpAttempts(op.id);
    try {
      const ok = await sender(op);
      if (ok) {
        sent++;
        await localDb.removeSyncOp(op.id);
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
  }
  return { sent, failed };
}

export async function clearQueue(): Promise<void> {
  await localDb.clearSyncQueue();
}