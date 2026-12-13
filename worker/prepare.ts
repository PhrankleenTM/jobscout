// Prepares applications for real adverts and writes them to out/ for review.
// Usage: npm run prepare -- [number of jobs]
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { generateApplication, verifyTruth, type JobInput } from "../functions/api/lib/tailor";
import { cvFileName, renderCv } from "../functions/api/lib/pdf";
import type { Preferences } from "../src/types";
import { mergePreferences } from "../shared/preferences";

try {
  process.loadEnvFile(".env.local");
} catch {
  // CI passes values in the environment.
}

const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
const userId = process.env.SCOUT_USER_ID;
if (!connectionString || !userId) throw new Error("Set the database URL and SCOUT_USER_ID.");

const limit = Math.max(1, Number(process.argv[2] ?? 5));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pool = new Pool({ connectionString, max: 2 });
pool.on("error", (error) => console.error("Database pool error:", error.message));

const client = await pool.connect();
await client.query("begin");
await client.query("select set_config('app.user_id', $1, true)", [userId]);
const prefsRow = await client.query("select data from preferences where user_id = $1", [userId]);
const prefs = mergePreferences(prefsRow.rows[0].data);
const jobs = await client.query(
  `select id, title, company, location, work_mode, posted_at, deadline, monthly_salary, description, source_url, apply_email, score
   from jobs
   where user_id = $1 and status in ('shortlisted', 'review', 'new')
   order by score desc nulls last, found_at asc
   limit $2`,
  [userId, limit],
);
await client.query("commit");
client.release();
await pool.end();

fs.mkdirSync("out", { recursive: true });
let index = 0;
for (const job of jobs.rows) {
  index++;
  if (index > 1) await sleep(Number(process.env.AI_DELAY_MS ?? 6500));
  const input: JobInput = {
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    workMode: job.work_mode,
    postedAt: job.posted_at ? new Date(job.posted_at).toISOString().slice(0, 10) : null,
    deadline: job.deadline ? new Date(job.deadline).toISOString().slice(0, 10) : null,
    monthlySalary: job.monthly_salary,
    description: job.description,
    sourceUrl: job.source_url,
    applyEmail: job.apply_email,
  };

  try {
    const draft = await generateApplication(input, prefs);
    const truth = await verifyTruth(draft, input, prefs);
    const pdf = await renderCv(draft, prefs);
    const base = path.join("out", `${String(index).padStart(2, "0")}-${job.id.slice(0, 8)}`);
    fs.writeFileSync(`${base}.pdf`, pdf);
    fs.writeFileSync(`${base}.json`, JSON.stringify({ job: input, draft, truth }, null, 2));

    console.log(`\n${index}. ${job.title} at ${job.company} (score ${job.score ?? "none"})`);
    console.log(`   CV: ${cvFileName(draft.cv.headline)}`);
    console.log(`   Truth check: ${truth.supported ? "supported" : `${truth.problems.length} problem(s)`}`);
    for (const problem of truth.problems) console.log(`   - ${problem}`);
  } catch (error) {
    console.log(`\n${index}. ${job.title}: failed, ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`\nWrote ${index} application(s) to out/.`);
