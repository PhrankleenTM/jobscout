// Runs real saved job links through the form agent without submitting, and
// prints a pass/fail table. Usage: npx tsx scripts/check-apply-links.ts [limit]
// Expected results are fixed per source; "?" means judge the row yourself.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { PDFDocument } from "pdf-lib";
import { fillApplicationForm } from "../worker/form-fill";
import { mergePreferences } from "../shared/preferences";

try {
  process.loadEnvFile(".env.local");
} catch {
  // CI passes values in the environment.
}

const limitPerSource = Number(process.argv[2] ?? 2);
const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
const userId = process.env.SCOUT_USER_ID;
if (!connectionString || !userId) throw new Error("Set the database URL and SCOUT_USER_ID.");

const pool = new Pool({ connectionString, max: 1 });
const db = await pool.connect();
await db.query("begin");
await db.query("select set_config('app.user_id', $1, true)", [userId]);
const prefs = mergePreferences((await db.query("select data from preferences")).rows[0].data);
const savedAnswers = (
  await db.query(`select answer_key as "answerKey", question, answer from saved_answers where user_id = $1`, [userId])
).rows;
const rows = (
  await db.query<{ source: string; title: string; url: string; apply_email: string | null }>(
    `select source, title, coalesce(apply_url, source_url) as url, apply_email
     from jobs where coalesce(apply_url, source_url) like 'http%' order by source, found_at desc`,
  )
).rows;
await db.query("commit");
db.release();
await pool.end();

// Two per source keeps a run short.
const picked: typeof rows = [];
const seen = new Map<string, number>();
for (const row of rows) {
  const n = seen.get(row.source) ?? 0;
  if (n >= limitPerSource) continue;
  seen.set(row.source, n + 1);
  picked.push(row);
}

const expectedFor = (row: (typeof rows)[number]): string => {
  // A stored application email is the strongest signal we have.
  if (row.source === "Telegram channels") return "?";
  if (row.apply_email) return "EMAIL";
  if (/indeed|jobberman/i.test(row.source)) return "BOARD";
  return "?";
};

function label(result: { status: string; reason?: string }): string {
  if (result.status === "email") return "EMAIL";
  if (result.status === "filled") return "FORM";
  const reason = (result.reason ?? "").toLowerCase();
  if (/job board|apply there/.test(reason)) return "BOARD";
  if (/login|sign in|account|password/.test(reason)) return "LOGIN_REQUIRED";
  if (/captcha/.test(reason)) return "CAPTCHA";
  return "BLOCKED";
}

const doc = await PDFDocument.create();
doc.addPage([595, 842]).drawText("Test CV", { x: 40, y: 800 });
const cvPath = path.join(os.tmpdir(), `jobscout-check-${Date.now()}.pdf`);
fs.writeFileSync(cvPath, await doc.save());

const lines: string[] = ["expected\tactual\tresult\turl\treason"];
let failures = 0;
for (const row of picked) {
  const expected = expectedFor(row);
  const started = Date.now();
  const result = await fillApplicationForm({
    url: row.url,
    prefs,
    draft: { coverLetter: "I am interested in this role and have attached my CV." },
    cvPath,
    savedAnswers,
  });
  const actual = label(result);
  const verdict = expected === "?" ? "CHECK" : actual === expected ? "PASS" : "FAIL";
  if (verdict === "FAIL") failures++;
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${verdict.padEnd(5)} expected ${expected.padEnd(14)} got ${actual.padEnd(14)} ${String(seconds).padStart(3)}s  ${row.url.slice(0, 80)}  ${result.reason ?? ""}`);
  lines.push(`${expected}\t${actual}\t${verdict}\t${row.url}\t${result.reason ?? ""}`);
}
fs.writeFileSync("test/apply-links.tsv", `${lines.join("\n")}\n`);
fs.rmSync(cvPath, { force: true });

console.log(`\n${picked.length} links, ${picked.length - failures} ok, ${failures} fail. Table saved to test/apply-links.tsv`);
process.exitCode = failures ? 1 : 0;
