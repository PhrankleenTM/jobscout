import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ensurePlan,
  paystackChargeSucceeded,
  paystackEventId,
  paystackPeriodEnd,
  paystackPlanId,
  paystackSignature,
  verifyPaystackSignature,
} from "../functions/api/lib/paystack";

const secret = "sk_test_example";
const body = JSON.stringify({ event: "charge.success", data: { reference: "ref-1", metadata: { user_id: "u1" } } });

test("a signed webhook body verifies", () => {
  assert.equal(verifyPaystackSignature(body, paystackSignature(body, secret), secret), true);
});

test("a changed body or wrong secret fails", () => {
  const signature = paystackSignature(body, secret);
  assert.equal(verifyPaystackSignature(`${body} `, signature, secret), false);
  assert.equal(verifyPaystackSignature(body, signature, "sk_test_other"), false);
  assert.equal(verifyPaystackSignature(body, undefined, secret), false);
});

test("the event id is stable for a repeated webhook", () => {
  const event = { event: "charge.success", data: { reference: "ref-1" } };
  assert.equal(paystackEventId(event), paystackEventId(event));
  assert.equal(paystackEventId(event), "charge.success:ref-1");
});

test("the plan comes from the metadata and unknown plans are ignored", () => {
  assert.equal(paystackPlanId({ data: { metadata: { plan_id: "pro" } } }), "pro");
  assert.equal(paystackPlanId({ data: { metadata: { plan_id: "enterprise" } } }), null);
  assert.equal(paystackPlanId({ data: {} }), null);
});

test("the period ends on Paystack's next payment date", () => {
  const end = paystackPeriodEnd({ data: { next_payment_date: "2027-01-15T10:00:00.000Z" } });
  assert.equal(end?.toISOString(), "2027-01-15T10:00:00.000Z");
});

test("without a next payment date the period is 30 days from payment", () => {
  const end = paystackPeriodEnd({ data: { paid_at: "2026-12-20T10:00:00.000Z" } });
  assert.equal(end?.toISOString(), "2027-01-19T10:00:00.000Z");
});

test("only a successful charge counts", () => {
  assert.equal(paystackChargeSucceeded({ event: "charge.success", data: { status: "success" } }), true);
  assert.equal(paystackChargeSucceeded({ event: "charge.success", data: { status: "failed" } }), false);
  assert.equal(paystackChargeSucceeded({ event: "subscription.create", data: {} }), false);
});

test("an existing Paystack plan is reused", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ status: true, data: [{ plan_code: "PLN_pro", name: "Job Scout Pro", amount: 750000, interval: "monthly" }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const code = await ensurePlan(secret, { name: "Job Scout Pro", amountNaira: 7500 });
    assert.equal(code, "PLN_pro");
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("a missing Paystack plan is created once", async () => {
  const calls: { url: string; method?: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method });
    if (init?.method === "POST") {
      return new Response(JSON.stringify({ status: true, data: { plan_code: "PLN_new", name: "Job Scout Pro", amount: 750000, interval: "monthly" } }), { status: 200 });
    }
    return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    const code = await ensurePlan(secret, { name: "Job Scout Pro", amountNaira: 7500 });
    assert.equal(code, "PLN_new");
    assert.equal(calls[0].method, undefined);
    assert.equal(calls[1].method, "POST");
  } finally {
    globalThis.fetch = original;
  }
});
