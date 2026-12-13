// AI budget: every Gemini call is reserved in Postgres first, so all workers
// and the API share one minute, day and per-user allowance.
import type { Pool } from "pg";

export class AiDailyLimitError extends Error {}

export interface BudgetCaps {
  perMinute: number;
  perDay: number;
}

/**
 * Caps come from the key's real quota, kept below it on purpose.
 * GEMINI_RPM and GEMINI_RPD are the provider limits, GEMINI_BUDGET_PERCENT
 * is how much of them we allow ourselves to use.
 */
export function budgetConfig(env: NodeJS.ProcessEnv = process.env): { rpm: number; rpd: number; percent: number; caps: BudgetCaps } {
  const rpm = Math.max(1, Number(env.GEMINI_RPM ?? 15));
  const rpd = Math.max(1, Number(env.GEMINI_RPD ?? 1500));
  const percent = Math.min(100, Math.max(10, Number(env.GEMINI_BUDGET_PERCENT ?? 80)));
  return { rpm, rpd, percent, caps: { perMinute: Math.floor((rpm * percent) / 100), perDay: Math.floor((rpd * percent) / 100) } };
}

/** Tells a per-minute throttle from an exhausted daily quota. */
export function classifyGeminiLimit(status: number, body: string): "minute" | "day" | null {
  if (status !== 429) return null;
  const text = body.toLowerCase();
  return /per.?day|daily|requests per day|\brpd\b|quota.*day/.test(text) ? "day" : "minute";
}

/** A short warning as the budget fills, or null when there is nothing to say. */
export function budgetWarning(used: number, cap: number): string | null {
  if (cap <= 0) return null;
  const share = used / cap;
  if (share >= 0.95) return `AI budget is almost gone: ${used} of ${cap} calls used today.`;
  if (share >= 0.8) return `AI budget is at ${Math.round(share * 100)}%: ${used} of ${cap} calls used today.`;
  return null;
}

export interface Reservation {
  allowed: boolean;
  reservationId?: string;
  reason?: string;
  usedToday: number;
  dailyCap: number;
}

interface Row {
  allowed: boolean;
  reservationId?: string;
  reason?: string;
  usedToday: number;
  dailyCap: number;
}

/** Reserves one call. Returns allowed false with a reason when a limit is hit. */
export async function reserveAiCall(pool: Pool, userId: string, kind: "ai_score" | "ai_tailor"): Promise<Reservation> {
  const { caps } = budgetConfig();
  const result = await pool.query<{ reservation: Row }>("select reserve_ai_call($1, $2, $3, $4) as reservation", [
    userId,
    kind,
    caps.perMinute,
    caps.perDay,
  ]);
  const row = result.rows[0]?.reservation;
  if (!row) throw new Error("The AI budget could not be checked.");
  return row;
}

/** Gives a reservation back when the call did not produce a result. */
export async function releaseAiCall(pool: Pool, reservationId: string | undefined): Promise<void> {
  if (!reservationId) return;
  await pool.query("select release_ai_call($1)", [reservationId]).catch(() => {});
}
