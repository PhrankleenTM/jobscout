import assert from "node:assert/strict";
import { test } from "node:test";
import { hashApiToken, newApiToken, TOKEN_PREFIX } from "../functions/api/lib/tokens";

test("a token carries the prefix and is random", () => {
  const one = newApiToken();
  const two = newApiToken();
  assert.ok(one.startsWith(TOKEN_PREFIX));
  assert.notEqual(one, two);
});

test("the hash is stable and hides the token", () => {
  const token = newApiToken();
  assert.equal(hashApiToken(token), hashApiToken(token));
  assert.equal(hashApiToken(token).includes(token), false);
  assert.notEqual(hashApiToken(token), hashApiToken(`${token}x`));
});
