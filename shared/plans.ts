// Plan limits and entitlement checks. The API and worker must use the same
// rules, so limits cannot be bypassed by calling the worker directly.
import type { Plan, PlanId, Usage, UsageKind } from "./types";

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    priceNaira: 0,
    limits: {
      scansPerDay: 1,
      applicationsPerMonth: 3,
      aiCallsPerHour: 20,
      browserMinutesPerDay: 10,
      emailsPerDay: 3,
      autoSubmit: false,
    },
  },
  beta: {
    id: "beta",
    name: "Beta",
    priceNaira: 0,
    limits: {
      scansPerDay: 2,
      applicationsPerMonth: 30,
      aiCallsPerHour: 120,
      browserMinutesPerDay: 60,
      emailsPerDay: 30,
      autoSubmit: false,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceNaira: 7500,
    limits: {
      scansPerDay: 2,
      applicationsPerMonth: 30,
      aiCallsPerHour: 120,
      browserMinutesPerDay: 60,
      emailsPerDay: 30,
      autoSubmit: false,
    },
  },
};

export const USAGE_LIMIT: Record<UsageKind, Exclude<keyof Plan["limits"], "autoSubmit">> = {
  scan: "scansPerDay",
  ai_score: "aiCallsPerHour",
  ai_tailor: "aiCallsPerHour",
  browser_apply: "browserMinutesPerDay",
  email_send: "emailsPerDay",
};

export function emptyUsage(): Usage {
  return { scan: 0, ai_score: 0, ai_tailor: 0, browser_apply: 0, email_send: 0 };
}

export function canUse(plan: Plan, kind: UsageKind, used: number, amount = 1): boolean {
  const limit = plan.limits[USAGE_LIMIT[kind]];
  return used + amount <= limit;
}

export function remaining(plan: Plan, kind: UsageKind, used: number): number {
  const limit = plan.limits[USAGE_LIMIT[kind]];
  return Math.max(0, limit - used);
}

export function planFor(id: string | null | undefined): Plan {
  if (id === "free" || id === "beta" || id === "pro") return PLANS[id];
  return PLANS.free;
}
