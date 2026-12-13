import { test } from "node:test";
import assert from "node:assert/strict";
import { paystackEventId, paystackSignature, verifyPaystackSignature } from "../functions/api/lib/paystack";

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
