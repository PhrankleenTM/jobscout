// Paystack helpers. The API calls and the signature check live here so the
// routes stay small, and the pure parts can be tested without a network.
import { createHmac } from "node:crypto";

const API = "https://api.paystack.co";

export function paystackSignature(rawBody: string, secret: string): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

export function verifyPaystackSignature(rawBody: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = paystackSignature(rawBody, secret);
  return signature.length === expected.length && signature.toLowerCase() === expected;
}

export interface PaystackEventData {
  reference?: string;
  status?: string;
  amount?: number;
  currency?: string;
  paid_at?: string;
  subscription_code?: string;
  email_token?: string;
  next_payment_date?: string;
  customer?: { email?: string; customer_code?: string };
  plan?: { plan_code?: string; name?: string; amount?: number; interval?: string };
  metadata?: { user_id?: string; plan_id?: string };
}

export interface PaystackEvent {
  event?: string;
  data?: PaystackEventData;
}

/** A stable id for the event, so a repeated webhook is processed once. */
export function paystackEventId(event: PaystackEvent): string {
  const reference = event.data?.reference ?? event.data?.subscription_code ?? "unknown";
  return `${event.event ?? "unknown"}:${reference}`;
}

/** The plan the applicant chose, carried through the payment metadata. */
export function paystackPlanId(event: PaystackEvent): string | null {
  const plan = event.data?.metadata?.plan_id;
  return plan === "free" || plan === "beta" || plan === "pro" ? plan : null;
}

/** When the paid period ends, from Paystack's next payment date when present. */
export function paystackPeriodEnd(event: PaystackEvent): Date | null {
  const next = event.data?.next_payment_date;
  const known = next ? new Date(next) : null;
  if (known && !Number.isNaN(known.getTime())) return known;
  const paid = event.data?.paid_at ? new Date(event.data.paid_at) : new Date();
  const base = Number.isNaN(paid.getTime()) ? new Date() : paid;
  return new Date(base.getTime() + 30 * 86_400_000);
}

/** A charge counts only when Paystack says the payment succeeded. */
export function paystackChargeSucceeded(event: PaystackEvent): boolean {
  if (event.event !== "charge.success") return false;
  return (event.data?.status ?? "success") === "success";
}

export class PaystackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaystackError";
  }
}

export interface PaystackPlan {
  plan_code: string;
  name: string;
  amount: number;
  interval: string;
  currency?: string;
}

async function paystackRequest<T>(secret: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
  if (!res.ok || !body.status) throw new PaystackError(body.message ?? `Paystack returned ${res.status}`);
  return body.data as T;
}

/** Finds the monthly plan for a price, creating it once on Paystack if needed.
 *  That way a secret key alone is enough to turn billing on. */
export async function ensurePlan(
  secret: string,
  input: { name: string; amountNaira: number; interval?: "monthly" | "annually" },
): Promise<string> {
  const interval = input.interval ?? "monthly";
  const plans = (await paystackRequest<PaystackPlan[]>(secret, "/plan")) ?? [];
  const match = plans.find(
    (plan) => plan.name === input.name && plan.amount === input.amountNaira * 100 && plan.interval === interval,
  );
  if (match) return match.plan_code;
  const created = await paystackRequest<PaystackPlan>(secret, "/plan", {
    method: "POST",
    body: JSON.stringify({ name: input.name, amount: input.amountNaira * 100, interval, currency: "NGN" }),
  });
  return created.plan_code;
}

export interface PaystackTransaction {
  status?: string;
  amount?: number;
  currency?: string;
  reference?: string;
  subscription_code?: string;
  metadata?: { user_id?: string; plan_id?: string };
}

export function verifyTransaction(secret: string, reference: string): Promise<PaystackTransaction> {
  return paystackRequest<PaystackTransaction>(secret, `/transaction/verify/${encodeURIComponent(reference)}`);
}

export function disableSubscription(secret: string, code: string, token: string): Promise<unknown> {
  return paystackRequest(secret, "/subscription/disable", { method: "POST", body: JSON.stringify({ code, token }) });
}
