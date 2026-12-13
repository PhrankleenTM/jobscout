// Usage: npm run apply-form -- <url> [--cv path.pdf] [--job <jobId>] [--submit --i-own-this-form]
import { Pool } from "pg";
import { fillApplicationForm } from "./form-fill";
import type { Preferences } from "../src/types";
import { mergePreferences } from "../shared/preferences";

try {
  process.loadEnvFile(".env.local");
} catch {
  // CI passes values in the environment.
}

const args = process.argv.slice(2);
const url = args[0] && !args[0].startsWith("--") ? args[0] : undefined;
const cvPath = args.includes("--cv") ? args[args.indexOf("--cv") + 1] : undefined;
const jobId = args.includes("--job") ? args[args.indexOf("--job") + 1] : undefined;
const allowSubmit = args.includes("--submit") && args.includes("--i-own-this-form");

if (!url) {
  console.error("Usage: npm run apply-form -- <url> [--cv path.pdf] [--job <jobId>] [--submit --i-own-this-form]");
  process.exit(1);
}

const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
const userId = process.env.SCOUT_USER_ID;
if (!connectionString || !userId) throw new Error("Set the database URL and SCOUT_USER_ID.");

const pool = new Pool({ connectionString, max: 1 });
pool.on("error", (error) => console.error("Database pool error:", error.message));
const db = await pool.connect();
await db.query("begin");
await db.query("select set_config('app.user_id', $1, true)", [userId]);
const prefs = mergePreferences((await db.query("select data from preferences")).rows[0].data);
const savedAnswers = (
  await db.query("select answer_key as \"answerKey\", question, answer from saved_answers where user_id = $1", [userId])
).rows;
const application = jobId
  ? (await db.query("select cover_letter from applications where job_id = $1 and user_id = $2", [jobId, userId])).rows[0]
  : null;
await db.query("commit");
db.release();
await pool.end();

const result = await fillApplicationForm({
  url,
  prefs,
  draft: { coverLetter: application?.cover_letter ?? "I am interested in this role and have attached my CV." },
  cvPath,
  allowSubmit,
  savedAnswers,
});

console.log(
  JSON.stringify(
    {
      status: result.status,
      reason: result.reason,
      submitted: result.submitted,
      filled: result.filled.map((f) => f.field),
      skipped: result.skipped,
      pageText: result.pageText,
    },
    null,
    1,
  ),
);
