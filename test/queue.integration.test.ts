// Queue checks against a real database. Skipped unless TEST_DB_URL is set.
// Run with: TEST_DB_URL=... npx tsx --test test/queue.integration.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { claim, complete, enqueue, fail, reap } from "../worker/queue";

const url = process.env.TEST_DB_URL;

test("queue: idempotency, one job per user, retry and reap", { skip: !url && "Set TEST_DB_URL." }, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const a = randomUUID();
  const b = randomUUID();
  try {
    const first = await enqueue(pool, { userId: a, kind: "scan", idempotencyKey: "day-1" });
    assert.ok(first);
    assert.equal(await enqueue(pool, { userId: a, kind: "scan", idempotencyKey: "day-1" }), null);

    const one = await claim(pool, "worker-1");
    assert.equal(one?.userId, a);
    // The same user's next scan waits while one is running.
    assert.equal(await claim(pool, "worker-1"), null);

    await complete(pool, one!.id, "worker-1");
    await enqueue(pool, { userId: b, kind: "scan", idempotencyKey: "day-1" });
    const two = await claim(pool, "worker-2");
    assert.equal(two?.userId, b);

    await fail(pool, two!, "worker-2", "temporary failure");
    const retried = await pool.query<{ status: string; attempts: number }>(
      "select status, attempts from queue.worker_jobs where id = $1",
      [two!.id],
    );
    assert.equal(retried.rows[0]?.status, "queued");
    assert.equal(retried.rows[0]?.attempts, 1);

    await pool.query(
      "update queue.worker_jobs set status = 'running', locked_until = now() - interval '1 minute' where id = $1",
      [two!.id],
    );
    assert.ok((await reap(pool)) >= 1);
  } finally {
    await pool.query("delete from queue.worker_jobs where user_id = any($1::uuid[])", [[a, b]]);
    await pool.end();
  }
});
