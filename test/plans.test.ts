import { test } from "node:test";
import assert from "node:assert/strict";
import { canUse, emptyUsage, planFor, PLANS, remaining } from "../shared/plans";

test("a free user can scan once a day", () => {
  assert.equal(canUse(PLANS.free, "scan", 0), true);
  assert.equal(canUse(PLANS.free, "scan", 1), false);
  assert.equal(remaining(PLANS.free, "scan", 1), 0);
});

test("beta and pro share the same application limit", () => {
  assert.equal(canUse(PLANS.beta, "email_send", 29), true);
  assert.equal(canUse(PLANS.beta, "email_send", 30), false);
  assert.equal(canUse(PLANS.pro, "email_send", 29), true);
});

test("an unknown plan falls back to free", () => {
  assert.equal(planFor("enterprise").id, "free");
  assert.equal(planFor(null).id, "free");
});

test("empty usage starts at zero for every kind", () => {
  const usage = emptyUsage();
  assert.deepEqual(Object.values(usage), [0, 0, 0, 0, 0]);
});
