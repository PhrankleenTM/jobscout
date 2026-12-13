// Handler registry for the worker daemon. Each handler runs for one user and
// must be idempotent, because a crashed job is retried.
import type { Pool } from "pg";
import type { JobKind, WorkerJob } from "../../shared/queue";
import { runScanForUser } from "../run";
import { runAutoSendForUser } from "../auto-send";
import { runApplyForUser } from "../process-apply";
import { checkApplicationsLeft, checkLimit, recordUsage } from "../entitlements";

export interface HandlerContext {
  job: WorkerJob;
  pool: Pool;
  /** Throws when the job should stop early without an error. */
  stopped: () => boolean;
}

export type Handler = (context: HandlerContext) => Promise<void>;

function must(check: { allowed: boolean; reason?: string }): void {
  if (!check.allowed) throw new Error(check.reason ?? "The plan limit is reached.");
}

const handlers: Partial<Record<JobKind, Handler>> = {
  async scan({ job, pool }) {
    must(await checkLimit(pool, job.userId, "scan"));
    await runScanForUser(job.userId);
    await recordUsage(pool, job.userId, "scan");
  },
  async send({ job, pool }) {
    must(await checkLimit(pool, job.userId, "email_send"));
    const result = await runAutoSendForUser(job.userId);
    if (result.sent > 0) await recordUsage(pool, job.userId, "email_send", result.sent);
  },
  async apply({ job, pool }) {
    must(await checkLimit(pool, job.userId, "browser_apply", 5));
    must(await checkApplicationsLeft(pool, job.userId));
    await runApplyForUser(job.userId);
    // A form run is billed as five browser minutes until real timing is recorded.
    await recordUsage(pool, job.userId, "browser_apply", 5);
  },
};

export function handlerFor(kind: JobKind): Handler | null {
  return handlers[kind] ?? null;
}

export function registeredKinds(): JobKind[] {
  return Object.keys(handlers) as JobKind[];
}
