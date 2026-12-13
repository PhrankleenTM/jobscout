// Queue contract shared by the dispatcher, the worker and the admin UI.
// The database table lives in the queue schema and has no row level security,
// so only the worker role may read or claim jobs.

export type JobKind = "scan" | "prepare" | "apply" | "send" | "notify" | "cleanup";

export type JobStatus = "queued" | "running" | "done" | "failed" | "dead";

export interface WorkerJob {
  id: string;
  userId: string;
  kind: JobKind;
  payload: Record<string, unknown>;
  status: JobStatus;
  priority: number;
  runAt: string;
  attempts: number;
  maxAttempts: number;
  lockedBy: string | null;
  lockedUntil: string | null;
  idempotencyKey: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export const JOB_PRIORITY: Record<JobKind, number> = {
  send: 100,
  apply: 90,
  notify: 80,
  prepare: 70,
  scan: 60,
  cleanup: 10,
};

/** Exponential backoff with a small deterministic jitter, capped at 30 minutes. */
export function retryDelayMs(attempts: number): number {
  const base = Math.min(30 * 60_000, 2 ** Math.max(1, attempts) * 15_000);
  const jitter = (attempts * 7919) % 5000;
  return base + jitter;
}

/** One scan or apply per user at a time, so two workers never race the same job. */
export function userLockKey(userId: string, kind: JobKind): string {
  return `user:${userId}:${kind}`;
}

export function isJobKind(value: string): value is JobKind {
  return ["scan", "prepare", "apply", "send", "notify", "cleanup"].includes(value);
}
