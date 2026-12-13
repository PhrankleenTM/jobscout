import { test } from "node:test";
import assert from "node:assert/strict";
import { generateEncryptionKey, openSecret, sealSecret } from "../functions/api/lib/secrets";

const key = Buffer.alloc(32, 7);
const other = Buffer.alloc(32, 8);

test("a secret survives a seal and open round trip", () => {
  const sealed = sealSecret("refresh-token-value", key, "v1");
  assert.equal(sealed.v, 1);
  assert.equal(sealed.keyId, "v1");
  assert.notEqual(sealed.ciphertext, "refresh-token-value");
  assert.equal(openSecret(sealed, key), "refresh-token-value");
});

test("a tampered ciphertext fails", () => {
  const sealed = sealSecret("refresh-token-value", key);
  assert.throws(() => openSecret({ ...sealed, ciphertext: Buffer.from("bad").toString("base64") }, key));
});

test("the wrong key fails", () => {
  const sealed = sealSecret("refresh-token-value", key);
  assert.throws(() => openSecret(sealed, other));
});

test("a generated key is 32 bytes", () => {
  assert.equal(Buffer.from(generateEncryptionKey(), "base64").length, 32);
});
