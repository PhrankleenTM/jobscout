// Encrypts integration secrets at rest. AES-256-GCM with a key id so keys can
// be rotated without guessing which key sealed a row.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface SealedSecret {
  v: 1;
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

const ALGORITHM = "aes-256-gcm";

/** Reads a 32-byte base64 key from an environment variable. */
export function encryptionKey(value: string | undefined): Buffer {
  if (!value) throw new Error("APP_ENCRYPTION_KEY is not set.");
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64 encoded.");
  return key;
}

export function sealSecret(plain: string, key: Buffer, keyId = "v1"): SealedSecret {
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return {
    v: 1,
    keyId,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

export function openSecret(sealed: SealedSecret, key: Buffer): string {
  if (sealed.v !== 1) throw new Error("Unsupported secret version.");
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes.");
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(sealed.iv, "base64"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

/** Generates a key for local development. Never commit the output. */
export function generateEncryptionKey(): string {
  return randomBytes(32).toString("base64");
}
