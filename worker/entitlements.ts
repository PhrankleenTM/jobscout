// Plan limits for queued work. Every check and every usage record is scoped to
// one user, so a shared worker cannot spend another account's allowance.
import type { Pool } from "pg";
import type { PlanLimits, UsageKind } from "../shared/types";

const WINDOW: Record<UsageKind, string> = {
  ai_score: "1 hour",
  ai_tailor: "1 hour",
  scan: "1 day",
  email_send: "1 day",
  browser_apply: "1 day",
};

function limitFor(limits: PlanLimits, kind: UsageKind): number {
  switch (kind) {
    case "scan":
      return limits.scansPerDay;
    case "email_send":
      return limits.emailsPerDay;
    case "browser_apply":
      return limits.browserMinutesPerDay;
    case "ai_score":
    case "ai_tailor":
      return limits.aiCallsPerHour;
  }
}

async function withUser<T>(pool: Pool, userId: string, fn: (db: import("pg").PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select set_config('app.user_id', $1, true)", [userId]);
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

export interface LimitCheck {
  allowed: boolean;
  reason?: string;
  used: number;
  limit: number;
}

export async function checkLimit(pool: Pool, userId: string, kind: UsageKind, amount = 1): Promise<LimitCheck> {
  return withUser(pool, userId, async (db) => {
    const row = await db.query<{ limits: PlanLimits }>(
      "select p.limits from subscriptions s join plans p on p.id = s.plan_id where s.user_id = $1",
      [userId],
    );
    const limits = row.rows[0]?.limits;
    // An account without a plan row keeps working, so a migration cannot lock people out.
    if (!limits) return { allowed: true, used: 0, limit: Number.POSITIVE_INFINITY };

    const used = await db.query<{ total: number }>(
      `select coalesce(sum(quantity), 0)::int as total from usage_events
       where user_id = $1 and kind = $2 and created_at > now() - $3::interval`,
      [userId, kind, WINDOW[kind]],
    );
    const usedCount = used.rows[0]?.total ?? 0;
    const limit = limitFor(limits, kind);
    if (usedCount + amount > limit) {
      return { allowed: false, reason: `Your plan's limit for ${kind.replace("_", " ")} is reached (${usedCount} of ${limit}).`, used: usedCount, limit };
    }
    return { allowed: true, used: usedCount, limit };
  });
}

/** Applications this month against the plan. */
export async function checkApplicationsLeft(pool: Pool, userId: string): Promise<LimitCheck> {
  return withUser(pool, userId, async (db) => {
    const row = await db.query<{ limits: PlanLimits }>(
      "select p.limits from subscriptions s join plans p on p.id = s.plan_id where s.user_id = $1",
      [userId],
    );
    const limits = row.rows[0]?.limits;
    if (!limits) return { allowed: true, used: 0, limit: Number.POSITIVE_INFINITY };
    const used = await db.query<{ total: number }>(
      "select count(*)::int as total from applications where user_id = $1 and sent_at >= date_trunc('month', now())",
      [userId],
    );
    const usedCount = used.rows[0]?.total ?? 0;
    if (usedCount >= limits.applicationsPerMonth) {
      return { allowed: false, reason: `Your plan's monthly application limit is reached (${usedCount} of ${limits.applicationsPerMonth}).`, used: usedCount, limit: limits.applicationsPerMonth };
    }
    return { allowed: true, used: usedCount, limit: limits.applicationsPerMonth };
  });
}

export async function recordUsage(
  pool: Pool,
  userId: string,
  kind: UsageKind,
  quantity = 1,
  costMicros = 0,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await withUser(pool, userId, (db) =>
    db.query(
      "insert into usage_events (user_id, kind, quantity, unit, cost_micros, metadata) values ($1, $2, $3, $4, $5, $6::jsonb)",
      [userId, kind, quantity, kind === "browser_apply" ? "minute" : "call", costMicros, JSON.stringify(metadata)],
    ),
  );
}
