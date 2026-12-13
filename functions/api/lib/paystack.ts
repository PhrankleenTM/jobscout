// Paystack helpers. The signature check is pure so it can be tested.
import { createHmac } from "node:crypto";

export function paystackSignature(rawBody: string, secret: string): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

export function verifyPaystackSignature(rawBody: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = paystackSignature(rawBody, secret);
  return signature.length === expected.length && signature.toLowerCase() === expected;
}

export interface PaystackEvent {
  event?: string;
  data?: {
    reference?: string;
    amount?: number;
    metadata?: { user_id?: string; plan_id?: string };
    subscription_code?: string;
  };
}

/** A stable id for the event, so a repeated webhook is processed once. */
export function paystackEventId(event: PaystackEvent): string {
  const reference = event.data?.reference ?? event.data?.subscription_code ?? "unknown";
  return `${event.event ?? "unknown"}:${reference}`;
}
