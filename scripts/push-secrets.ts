// Pushes repository secrets with the GitHub API, using the token in .env.local.
// Values come from the environment and are never printed.
import { readFileSync } from "node:fs";
import sealedbox from "tweetnacl-sealedbox-js";

try {
  process.loadEnvFile(".env.local");
} catch {
  // CI can pass the values in the environment instead.
}

const repo = "PhrankleenTM/jobscout";
const token = readFileSync(".env.local", "utf8")
  .split(/\r?\n/)
  .find((line) => line.startsWith("GITHUB_DISPATCH_TOKEN="))!
  .slice("GITHUB_DISPATCH_TOKEN=".length)
  .trim();
const headers = {
  authorization: `Bearer ${token}`,
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
  "content-type": "application/json",
};

const keyRes = await fetch(`https://api.github.com/repos/${repo}/actions/secrets/public-key`, { headers });
if (!keyRes.ok) throw new Error(`public key: ${keyRes.status}`);
const { key, key_id } = (await keyRes.json()) as { key: string; key_id: string };
const publicKey = Buffer.from(key, "base64");

const wanted: Record<string, string | undefined> = {
  WORKER_DATABASE_URL: process.env.WORKER_DATABASE_URL,
  APP_ENCRYPTION_KEY: process.env.APP_ENCRYPTION_KEY,
  GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET,
  X_BEARER_TOKEN: process.env.X_BEARER_TOKEN,
};

for (const [name, value] of Object.entries(wanted)) {
  if (!value) {
    console.log(`${name}: skipped, no value`);
    continue;
  }
  const sealed = sealedbox.seal(Buffer.from(value, "utf8"), new Uint8Array(publicKey));
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/secrets/${name}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ encrypted_value: Buffer.from(sealed).toString("base64"), key_id }),
  });
  console.log(`${name}: ${res.status === 201 || res.status === 204 ? "saved" : `failed ${res.status}`}`);
}
