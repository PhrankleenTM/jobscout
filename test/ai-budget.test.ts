import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetConfig, budgetWarning, classifyGeminiLimit } from "../functions/api/lib/ai-budget";

test("budget caps stay below the provider quota", () => {
  const { caps } = budgetConfig({ GEMINI_RPM: "15", GEMINI_RPD: "1500", GEMINI_BUDGET_PERCENT: "80" } as NodeJS.ProcessEnv);
  assert.equal(caps.perMinute, 12);
  assert.equal(caps.perDay, 1200);
});

test("budget defaults leave headroom", () => {
  const { caps, percent } = budgetConfig({} as NodeJS.ProcessEnv);
  assert.ok(caps.perMinute > 0 && caps.perDay > 0);
  assert.ok(percent < 100);
});

test("a daily quota error is told from a per-minute one", () => {
  assert.equal(
    classifyGeminiLimit(429, '{"error":{"message":"Quota exceeded for GenerateRequestsPerDayPerProjectPerModel"}}'),
    "day",
  );
  assert.equal(classifyGeminiLimit(429, '{"error":{"message":"Resource exhausted: requests per minute"}}'), "minute");
  assert.equal(classifyGeminiLimit(500, "boom"), null);
});

test("warnings appear as the budget fills", () => {
  assert.equal(budgetWarning(10, 100), null);
  assert.match(budgetWarning(85, 100) ?? "", /85%/);
  assert.match(budgetWarning(99, 100) ?? "", /almost gone/);
});
