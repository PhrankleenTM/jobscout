// Durable job queue on Postgres. The queue schema has no row level security,
// so only the worker role may read it. Every handler runs in its own
// transaction with app.user_id set before touching user-owned tables.
import type { Pool } from "pg";
import { retryDelayMs, type JobKind, type WorkerJob } from "../shared/queue";

interface Row {
  id: string;
  user_id: string;
  kind: JobKind;
  payload: Record<string, unknown>;
  status: WorkerJob["status"];
  priority: number;
  run_at: Date;
  attempts: number;
  max_attempts: number;
  locked_by: string | null;
  locked_until: Date | null;
  idempotency_key: string | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

function toJob(row: Row): WorkerJob {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    payload: row.payload,
    status: row.status,
    priority: row.priority,
    runAt: row.run_at.toISOString(),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    lockedBy: row.locked_by,
    lockedUntil: row.locked_until?.toISOString() ?? null,
    idempotencyKey: row.idempotency_key,
    lastError: row.last_error,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface EnqueueInput {
  userId: string;
  kind: JobKind;
  payload?: Record<string, unknown>;
  priority?: number;
  runAt?: Date;
  idempotencyKey?: string;
  maxAttempts?: number;
}

/** Returns the new job id, or null when the idempotency key already exists. */
export async function enqueue(pool: Pool, input: EnqueueInput): Promise<string | null> {
  const result = await pool.query<{ id: string }>(
    `insert into queue.worker_jobs
       (user_id, kind, payload, priority, run_at, idempotency_key, max_attempts)
     values ($1, $2, $3::jsonb, $4, coalesce($5::timestamptz, now()), $6, $7)
     on conflict (user_id, kind, idempotency_key) where idempotency_key is not null do nothing
     returning id`,
    [
      input.userId,
      input.kind,
      JSON.stringify(input.payload ?? {}),
      input.priority ?? 0,
      input.runAt ?? null,
      input.idempotencyKey ?? null,
      input.maxAttempts ?? 3,
    ],
  );
  return result.rows[0]?.id ?? null;
}

/** Claims one ready job. One running scan or apply per user is enforced. */
export async function claim(pool: Pool, workerId: string, lockMinutes = 15): Promise<WorkerJob | null> {
  const result = await pool.query<Row>(
    `with next as (
       select j.id
       from queue.worker_jobs j
       where j.status = 'queued'
         and j.run_at <= now()
         and not exists (
           select 1 from queue.worker_jobs running
           where running.user_id = j.user_id
             and running.kind = j.kind
             and running.status = 'running'
             and running.locked_until > now()
         )
       order by j.priority desc, j.run_at
       for update skip locked
       limit 1
     )
     update queue.worker_jobs j
     set status = 'running',
         locked_by = $1,
         locked_until = now() + ($2 || ' minutes')::interval,
         attempts = attempts + 1,
         updated_at = now()
     from next
     where j.id = next.id
     returning j.*`,
    [workerId, lockMinutes],
  );
  return result.rows[0] ? toJob(result.rows[0]) : null;
}

export async function heartbeat(pool: Pool, jobId: string, workerId: string, lockMinutes = 15): Promise<void> {
  await pool.query(
    `update queue.worker_jobs
     set locked_until = now() + ($3 || ' minutes')::interval, updated_at = now()
     where id = $1 and locked_by = $2 and status = 'running'`,
    [jobId, workerId, lockMinutes],
  );
}

export async function complete(pool: Pool, jobId: string, workerId: string): Promise<void> {
  await pool.query(
    `update queue.worker_jobs
     set status = 'done', locked_by = null, locked_until = null, updated_at = now()
     where id = $1 and locked_by = $2 and status = 'running'`,
    [jobId, workerId],
  );
}

/** Finishes a job that cannot run, such as a plan limit, without retrying it. */
export async function finishWithNote(pool: Pool, jobId: string, workerId: string, note: string): Promise<void> {
  await pool.query(
    `update queue.worker_jobs
     set status = 'done', last_error = $3, locked_by = null, locked_until = null, updated_at = now()
     where id = $1 and locked_by = $2 and status = 'running'`,
    [jobId, workerId, note.slice(0, 2000)],
  );
}

/** Retries with backoff, or moves the job to dead after the last attempt. */
export async function fail(pool: Pool, job: WorkerJob, workerId: string, error: string): Promise<void> {
  const dead = job.attempts >= job.maxAttempts;
  const delay = retryDelayMs(job.attempts);
  await pool.query(
    `update queue.worker_jobs
     set status = $3,
         last_error = $4,
         locked_by = null,
         locked_until = null,
         run_at = case when $3 = 'queued' then now() + ($5 || ' milliseconds')::interval else run_at end,
         updated_at = now()
     where id = $1 and locked_by = $2 and status = 'running'`,
    [job.id, workerId, dead ? "dead" : "queued", error.slice(0, 2000), delay],
  );
}

/** Returns expired running jobs to the queue after a worker crash. */
export async function reap(pool: Pool): Promise<number> {
  const result = await pool.query(
    `update queue.worker_jobs
     set status = case when attempts >= max_attempts then 'dead' else 'queued' end,
         last_error = coalesce(last_error, 'Worker lock expired'),
         locked_by = null,
         locked_until = null,
         run_at = case when attempts >= max_attempts then run_at else now() end,
         updated_at = now()
     where status = 'running' and locked_until < now()`
  );
  return result.rowCount ?? 0;
}

export async function queueDepth(pool: Pool): Promise<Record<string, number>> {
  const result = await pool.query<{ status: string; count: string }>(
    `select status, count(*)::text as count from queue.worker_jobs group by status`,
  );
  return Object.fromEntries(result.rows.map((row) => [row.status, Number(row.count)]));
}
