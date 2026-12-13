// Handler registry for the worker daemon. Each handler runs for one user and
// must be idempotent, because a crashed job is retried.
import type { Pool } from "pg";
import type { JobKind, WorkerJob } from "../../shared/queue";
import { runScanForUser } from "../run";
import { runAutoSendForUser } from "../auto-send";
import { checkLimit, recordUsage } from "../entitlements";
import { finishWithNote } from "../queue";

export interface HandlerContext {
  job: WorkerJob;
  pool: Pool;
  /** Throws when the job should stop early without an error. */
  stopped: () => boolean;
}

export type Handler = (context: HandlerContext) => Promise<void>;

const handlers: Partial<Record<JobKind, Handler>> = {
  async scan({ job, pool }) {
    const check = await checkLimit(pool, job.userId, "scan");
    // A plan limit will not clear by retrying, so the job ends here with a note.
    if (!check.allowed) {
      await finishWithNote(pool, job.id, job.lockedBy ?? "worker", check.reason ?? "Scan limit reached");
      return;
    }
    await runScanForUser(job.userId);
    await recordUsage(pool, job.userId, "scan");
  },
  async send({ job, pool }) {
    const check = await checkLimit(pool, job.userId, "email_send");
    if (!check.allowed) {
      await finishWithNote(pool, job.id, job.lockedBy ?? "worker", check.reason ?? "Email limit reached");
      return;
    }
    const result = await runAutoSendForUser(job.userId);
    if (result.sent > 0) await recordUsage(pool, job.userId, "email_send", result.sent);
  },
};

export function handlerFor(kind: JobKind): Handler | null {
  return handlers[kind] ?? null;
}

export function registeredKinds(): JobKind[] {
  return Object.keys(handlers) as JobKind[];
}
