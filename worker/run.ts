// Collects jobs from every source, removes duplicates, applies the hard rules, and stores them in Neon.
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { checkJob } from "../src/rules";
import type { Preferences } from "../src/types";
import { hotNigerianJobs } from "./sources/hotnigerianjobs";
import { indeedAlerts } from "./sources/indeed";
import { jobbermanAlerts } from "./sources/jobberman";
import { myJobMag } from "./sources/myjobmag";
import { remotive } from "./sources/remotive";
import type { Source, SourceJob } from "./sources/types";

try {
  process.loadEnvFile(".env.local");
} catch {
  // In CI the values come from the environment instead.
}

const SOURCES: Source[] = [myJobMag, hotNigerianJobs, remotive, jobbermanAlerts, indeedAlerts];

const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|inc|nigeria)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** Same advert from two sources collapses to one row. */
export function fingerprint(job: SourceJob): string {
  const company = clean(job.company);
  const known = company && company !== "unknown employer";
  const base = known ? `${clean(job.title)}|${company}` : `${clean(job.title)}|${job.sourceUrl}`;
  return createHash("sha256").update(base).digest("hex");
}

function summarise(jobs: SourceJob[]): string {
  const counts = new Map<string, number>();
  for (const job of jobs) counts.set(job.source, (counts.get(job.source) ?? 0) + 1);
  return [...counts].map(([name, n]) => `${name}: ${n}`).join(", ");
}

async function main() {
  const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
  const userId = process.env.SCOUT_USER_ID;
  if (!connectionString) throw new Error("Set SCOUT_DATABASE_URL (or APP_DATABASE_URL) to the API connection string.");
  if (!userId) throw new Error("Set SCOUT_USER_ID to the auth user id.");

  const runId = `collect-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const pool = new Pool({ connectionString, max: 2 });
  const client = await pool.connect();
  const log = async (level: "info" | "warn" | "error", message: string, detail?: unknown) => {
    console.log(`[${level}] ${message}`);
    await client.query(
      "insert into run_logs (user_id, run_id, kind, level, message, detail) values ($1, $2, 'collect', $3, $4, $5::jsonb)",
      [userId, runId, level, message, detail ? JSON.stringify(detail) : null],
    );
  };

  try {
    await client.query("begin");
    await client.query("select set_config('app.user_id', $1, true)", [userId]);
    const prefsRow = await client.query("select data from preferences where user_id = $1", [userId]);
    const prefs = (prefsRow.rows[0]?.data ?? {}) as Preferences;

    const chosen = prefs.sources?.length ? SOURCES.filter((s) => prefs.sources.includes(s.name)) : SOURCES;
    const settled = await Promise.allSettled(chosen.map((source) => source.fetchJobs()));

    const jobs: SourceJob[] = [];
    const seen = new Set<string>();
    let duplicates = 0;
    settled.forEach((result, i) => {
      if (result.status === "rejected") {
        console.log(`[warn] ${chosen[i].name} failed: ${String(result.reason)}`);
        return;
      }
      for (const job of result.value) {
        const key = fingerprint(job);
        if (seen.has(key)) {
          duplicates++;
          continue;
        }
        seen.add(key);
        jobs.push(job);
      }
    });

    const counts = { pass: 0, review: 0, reject: 0, stored: 0 };
    for (const job of jobs) {
      const verdict = checkJob(
        {
          id: job.sourceUrl,
          title: job.title,
          company: job.company,
          location: job.location,
          workMode: job.workMode,
          postedAt: job.postedAt,
          deadline: job.deadline,
          description: job.description,
          monthlySalary: job.monthlySalary,
        },
        prefs,
      );
      counts[verdict.status === "pass" ? "pass" : verdict.status === "review" ? "review" : "reject"]++;
      const status = verdict.status === "pass" ? "new" : verdict.status === "review" ? "review" : "rejected";
      const email = job.description.match(EMAIL)?.[0] ?? null;
      const result = await client.query(
        `insert into jobs (user_id, source, source_url, title, company, location, work_mode, description,
                           monthly_salary, posted_at, deadline, apply_method, apply_email, apply_url,
                           fingerprint, status, reject_reasons, raw)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
         on conflict (user_id, fingerprint) do update set
           title = excluded.title,
           company = excluded.company,
           location = excluded.location,
           work_mode = excluded.work_mode,
           description = excluded.description,
           monthly_salary = coalesce(excluded.monthly_salary, jobs.monthly_salary),
           posted_at = coalesce(excluded.posted_at, jobs.posted_at),
           deadline = coalesce(excluded.deadline, jobs.deadline),
           apply_email = coalesce(excluded.apply_email, jobs.apply_email),
           updated_at = now()`,
        [
          userId,
          job.source,
          job.sourceUrl,
          job.title,
          job.company,
          job.location || null,
          job.workMode === "Unknown" ? null : job.workMode,
          job.description,
          job.monthlySalary,
          job.postedAt,
          job.deadline,
          email ? "email" : "unknown",
          email,
          job.sourceUrl,
          fingerprint(job),
          status,
          verdict.reasons,
          JSON.stringify(job),
        ],
      );
      counts.stored += result.rowCount ?? 0;
    }

    const summary = `Collected ${jobs.length} unique jobs from ${chosen.length} sources (${duplicates} duplicates removed). ${summarise(jobs)}. Pass ${counts.pass}, review ${counts.review}, reject ${counts.reject}.`;
    await log("info", summary, counts);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error(error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
