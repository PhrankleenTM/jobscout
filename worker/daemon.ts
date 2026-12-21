// Long-running worker. It claims one queued job at a time, runs it for that
// job's user, and keeps the queue healthy. No user id comes from the environment.
import os from "node:os";
import { Pool } from "pg";
import { JOB_PRIORITY } from "../shared/queue";
import { handlerFor } from "./handlers";
import { claim, complete, fail, heartbeat, queueDepth, reap } from "./queue";

try {
  process.loadEnvFile(".env.local");
} catch {
  // The host passes values in the environment.
}

const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set SCOUT_DATABASE_URL (or APP_DATABASE_URL).");

const workerId = `${os.hostname()}-${process.pid}`;
const pollMs = Number(process.env.WORKER_POLL_MS ?? 5000);
// Once mode is useful for cron and CI: drain what is ready, then exit.
const once = process.env.WORKER_ONCE === "1";
const pool = new Pool({ connectionString, max: 4 });
pool.on("error", (error) => console.error("Database pool error:", error.message));

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(`${signal}: finishing the current job, then stopping.`);
    stopping = true;
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Only one replica schedules, so a day is never enqueued twice. */
async function schedule(): Promise<void> {
  const db = await pool.connect();
  try {
    const lock = await db.query<{ locked: boolean }>("select pg_try_advisory_lock(hashtext('job-scout-scheduler')) as locked");
    if (!lock.rows[0]?.locked) return;
    try {
      const result = await db.query<{ count: number }>("select queue.schedule_daily_scans() as count");
      const count = result.rows[0]?.count ?? 0;
      if (count > 0) console.log(`Scheduled ${count} daily scan(s).`);
      const dropped = await db.query<{ count: number }>("select downgrade_expired_subscriptions() as count");
      if ((dropped.rows[0]?.count ?? 0) > 0) console.log(`Downgraded ${dropped.rows[0].count} expired plan(s).`);
    } finally {
      await db.query("select pg_advisory_unlock(hashtext('job-scout-scheduler'))");
    }
  } finally {
    db.release();
  }
}

async function workOne(): Promise<boolean> {
  const job = await claim(pool, workerId);
  if (!job) return false;
  console.log(`Claimed ${job.kind} ${job.id} for user ${job.userId} (attempt ${job.attempts}/${job.maxAttempts}).`);

  const handler = handlerFor(job.kind);
  if (!handler) {
    await fail(pool, job, workerId, `No handler for ${job.kind} yet.`);
    return true;
  }

  const beat = setInterval(() => {
    heartbeat(pool, job.id, workerId).catch((error) => console.error("Heartbeat failed:", error.message));
  }, 60_000);
  try {
    await handler({ job, pool, stopped: () => stopping });
    await complete(pool, job.id, workerId);
    console.log(`Finished ${job.kind} ${job.id}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Failed ${job.kind} ${job.id}: ${message}`);
    await fail(pool, job, workerId, message);
  } finally {
    clearInterval(beat);
  }
  return true;
}

let lastSchedule = 0;
const concurrency = Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 1));
console.log(`Worker ${workerId} started with ${concurrency} slot(s). Priority: ${JSON.stringify(JOB_PRIORITY)}`);
const running = new Set<Promise<boolean>>();
try {
  while (!stopping || running.size > 0) {
    try {
      // Reaping and scheduling are cheap and safe to repeat.
      if (Date.now() - lastSchedule > 60 * 60_000) {
        await reap(pool);
        // A one-off drain does not need to enqueue the day's work again.
        if (process.env.WORKER_SCHEDULE !== "0") await schedule();
        lastSchedule = Date.now();
        console.log("Queue depth:", await queueDepth(pool));
      }
      // Keep every slot busy. claim() already stops two workers taking the same job.
      while (!stopping && running.size < concurrency) {
        const task = workOne();
        running.add(task);
        task.finally(() => running.delete(task)).catch(() => {});
      }
      if (running.size === 0) {
        if (once || stopping) break;
        await sleep(pollMs);
      } else {
        await Promise.race(running);
      }
    } catch (error) {
      console.error("Worker loop error:", error instanceof Error ? error.message : error);
      // A scheduled one-shot run should fail loudly and let the next run retry.
      if (once) {
        process.exitCode = 1;
        break;
      }
      await sleep(pollMs);
    }
  }
  await Promise.allSettled(running);
} finally {
  await pool.end();
  console.log("Worker stopped.");
}
