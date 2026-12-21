// Personal API tokens for the browser extension. Only the hash is stored,
// so a leaked database cannot be replayed as a token.
import { createHash, randomBytes } from "node:crypto";

export const TOKEN_PREFIX = "js_";

export function newApiToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
}

export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
