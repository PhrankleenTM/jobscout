import { test } from "node:test";
import assert from "node:assert/strict";
import { retryDelayMs } from "../shared/queue";

test("retry delays grow and stay under the cap", () => {
  const first = retryDelayMs(1);
  const second = retryDelayMs(2);
  const later = retryDelayMs(10);
  assert.ok(first > 0);
  assert.ok(second > first);
  assert.ok(later <= 30 * 60_000 + 5000);
});
