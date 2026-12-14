// Collects jobs from every source, removes duplicates, applies the hard rules,
// stores them in Neon, then has the AI extract details and score the survivors.
// It runs for one user at a time so the worker can serve many accounts.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { Pool, type PoolClient } from "pg";
import { gemini, geminiConfigured } from "./ai/gemini";
import { AiDailyLimitError, budgetWarning, releaseAiCall, reserveAiCall } from "../functions/api/lib/ai-budget";
import type { FeedbackExample, ScoreJob } from "./ai/types";
import { classifyApplyLink } from "../functions/api/lib/apply-kind";
import { checkJob, roleMatches } from "../src/rules";
import type { Preferences } from "../src/types";
import { mergePreferences } from "../shared/preferences";
import { notifyUser } from "./notify";
import { hotNigerianJobs } from "./sources/hotnigerianjobs";import { indeedAlerts } from "./sources/indeed";
import { jobbermanAlerts } from "./sources/jobberman";
import { myJobMag } from "./sources/myjobmag";
import { remotive } from "./sources/remotive";
import { telegramChannels } from "./sources/telegram";
import type { Source, SourceJob } from "./sources/types";

try {
  process.loadEnvFile(".env.local");
} catch {
  // In CI the values come from the environment instead.
}

const SOURCES: Source[] = [myJobMag, hotNigerianJobs, remotive, jobbermanAlerts, indeedAlerts, telegramChannels];

const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|inc|nigeria)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const BAD_EMAIL = /example\.com|sentry|wixpress|domain\.com|yourdomain|email\.com|@2x|\.png|\.jpg|\.webp/i;
const BOARD_DOMAIN = /(^|\.)(myjobmag|hotnigerianjobs|jobberman|indeed|linkedin|glassdoor)\.com$/i;

/** The best application email on a listing page.
 *  Never the job board's own address, and it prefers one near apply wording. */
function findEmail(html: string, pageUrl: string): string | null {
  let pageHost = "";
  try {
    pageHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    // No usable page URL.
  }
  const decoded = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ");
  const mailto = [...html.matchAll(/mailto:([^"'?>\s]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const plain = [...decoded.matchAll(new RegExp(EMAIL.source, "gi"))].map((m) => m[0]);
  const candidates = [...new Set([...mailto, ...plain].map((e) => e.trim().toLowerCase()))].filter((e) => !BAD_EMAIL.test(e));
  const usable = candidates.filter((e) => {
    const domain = e.split("@")[1] ?? "";
    const ownPage = pageHost && (domain === pageHost || domain.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${domain}`));
    return !ownPage && !BOARD_DOMAIN.test(domain);
  });
  const score = (e: string) => {
    const at = decoded.toLowerCase().indexOf(e);
    const near = at < 0 ? "" : decoded.slice(Math.max(0, at - 200), at + 200).toLowerCase();
    return (/send|submit|apply|application|resume|curriculum|\bcv\b|forward/.test(near) ? 2 : 0) + (/career|recruit|hr@|jobs@|talent/.test(e) ? 1 : 0);
  };
  return usable.sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** A likely application or careers link on a listing page. */
function findApplyLink(html: string, base: string): string | null {
  const hrefs = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  for (const href of hrefs) {
    if (!/(apply|career|vacanc|recruit|application|form)/i.test(href)) continue;
    if (/facebook|twitter|linkedin|instagram|whatsapp|t\.me|mailto|javascript:/i.test(href)) continue;
    try {
      const url = new URL(href, base).toString();
      if (classifyApplyLink({ url }).key === "board") continue;
      return url;
    } catch {
      // Ignore malformed links.
    }
  }
  return null;
}

/** Same advert from two sources collapses to one row. */
export function fingerprint(job: SourceJob): string {
  const company = clean(job.company);
  const known = company && company !== "unknown employer";
  const base = known ? `${clean(job.title)}|${company}` : `${clean(job.title)}|${clean(job.description).slice(0, 160)}`;
  return createHash("sha256").update(base).digest("hex");
}

function summarise(jobs: SourceJob[]): string {
  const counts = new Map<string, number>();
  for (const job of jobs) counts.set(job.source, (counts.get(job.source) ?? 0) + 1);
  return [...counts].map(([name, n]) => `${name}: ${n}`).join(", ");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runScanForUser(userId: string): Promise<void> {
  const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set SCOUT_DATABASE_URL (or APP_DATABASE_URL) to the API connection string.");

  const runId = `collect-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const failures: string[] = [];
  const pool = new Pool({ connectionString, max: 2 });
  // A dropped idle connection must not crash the whole run.
  pool.on("error", (error) => console.error("Database pool error:", error.message));

  /** Runs one short transaction with the row level security user set. */
  async function withUser<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
    const db = await pool.connect();
    try {
      await db.query("begin");
      await db.query("select set_config('app.user_id', $1, true)", [userId]);
      const result = await fn(db);
      await db.query("commit");
      return result;
    } catch (error) {
      await db.query("rollback").catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }

  const log = (db: PoolClient, level: "info" | "warn" | "error", message: string, detail?: unknown) =>
    db.query(
      "insert into run_logs (user_id, run_id, kind, level, message, detail) values ($1, $2, 'collect', $3, $4, $5::jsonb)",
      [userId, runId, level, message, detail ? JSON.stringify(detail) : null],
    );

  try {
    const { prefs, summary } = await withUser(async (db) => {
      const prefsRow = await db.query("select data from preferences where user_id = $1", [userId]);
      const prefs = mergePreferences(prefsRow.rows[0]?.data);

      const channels = await db.query(
        "select username from telegram_channels where user_id = $1 and enabled order by added_at",
        [userId],
      );
      const telegramList = channels.rows.map((row) => row.username as string);
      const context = { telegramChannels: telegramList, roles: prefs.roles };

      // The source catalog decides what is allowed. User choices narrow it.
      const allowed = await db.query(
        `select s.id
         from user_sources us join source_catalog s on s.id = us.source_id
         where us.user_id = $1 and us.enabled and s.enabled`,
        [userId],
      );
      const allowedIds = new Set(allowed.rows.map((row) => row.id as string));
      const chosen = SOURCES.filter((source) => {
        if (source.id === "telegram") return telegramList.length > 0 && allowedIds.has("telegram");
        if (allowedIds.size === 0) {
          return prefs.sources?.length ? prefs.sources.includes(source.name) : true;
        }
        return allowedIds.has(source.id);
      });
      if (telegramList.length && !chosen.some((source) => source.id === "telegram")) {
        await log(
          db,
          "warn",
          `${telegramList.length} Telegram channel(s) are linked, but the Telegram source is off, so they were not read.`,
        );
      }
      const settled = await Promise.allSettled(chosen.map((source) => source.fetchJobs(context)));

      const jobs: SourceJob[] = [];
      const seen = new Set<string>();
      let duplicates = 0;
      settled.forEach((result, i) => {
        if (result.status === "rejected") {
          const message = `${chosen[i].name}: ${String(result.reason)}`;
          failures.push(message);
          console.warn(`[warn] ${message}`);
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
        const result = await db.query(
          `insert into jobs (user_id, source, source_url, title, company, location, work_mode, description,
                             monthly_salary, posted_at, deadline, apply_method, apply_email, apply_url,
                             fingerprint, status, reject_reasons, raw)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
           on conflict (user_id, fingerprint) do update set
             title = excluded.title,
             company = excluded.company,
             location = excluded.location,
             work_mode = excluded.work_mode,
             description = excluded.description ||
               case when jobs.description ~ 'Application contact'
                 then E'\\n\\n' || substring(jobs.description from 'Application contact.*')
                 else '' end,
             monthly_salary = coalesce(excluded.monthly_salary, jobs.monthly_salary),
             posted_at = coalesce(excluded.posted_at, jobs.posted_at),
             deadline = coalesce(excluded.deadline, jobs.deadline),
             apply_email = coalesce(excluded.apply_email, jobs.apply_email),
             apply_url = excluded.apply_url,
             apply_method = case when coalesce(excluded.apply_email, jobs.apply_email) is not null then 'email' else excluded.apply_method end,
             -- A job rejected by the rules before it was ever scored gets another
             -- chance when it passes now, for example after a preferences change.
             status = case when jobs.status = 'rejected' and jobs.score is null and excluded.status in ('new', 'review')
                           then excluded.status else jobs.status end,
             reject_reasons = case when jobs.status = 'rejected' and jobs.score is null and excluded.status in ('new', 'review')
                                   then excluded.reject_reasons else jobs.reject_reasons end,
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
            email ? "email" : job.applyUrl ? "form" : "unknown",
            email,
            job.applyUrl ?? job.sourceUrl,
            fingerprint(job),
            status,
            verdict.reasons,
            JSON.stringify(job),
          ],
        );
        counts.stored += result.rowCount ?? 0;
      }

      const summary = `Collected ${jobs.length} unique jobs from ${chosen.length} sources (${duplicates} duplicates removed). ${summarise(jobs)}. Pass ${counts.pass}, review ${counts.review}, reject ${counts.reject}.`;
      await log(db, "info", summary, counts);
      console.log(summary);
      return { prefs, summary };
    });

    // The feeds often omit the email or apply link that is on the listing page itself.
    // Only open pages on the Nigerian boards. Indeed and Jobberman are never fetched.
    const toEnrich = await withUser(async (db) => {
      const rows = await db.query(
        `select id, source_url from jobs
         where user_id = $1 and apply_email is null and status in ('new', 'review')
           and source in ('HotNigerianJobs', 'MyJobMag') and source_url like 'http%'
         order by found_at limit 15`,
        [userId],
      );
      return rows.rows as { id: string; source_url: string }[];
    });
    let enriched = 0;
    for (const row of toEnrich) {
      try {
        const res = await fetch(row.source_url, {
          headers: { "user-agent": "JobScout/0.1 (+personal job search)" },
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) continue;
        const html = await res.text();
        const email = findEmail(html, row.source_url);
        const link = email ? null : findApplyLink(html, row.source_url);
        if (email) {
          await withUser(async (db) => {
            await db.query(
              `update jobs set apply_email = $2, apply_method = 'email',
                 description = description || $3, updated_at = now()
               where id = $1 and user_id = $4`,
              [row.id, email, `\n\nApplication contact from the listing page: ${email}`, userId],
            );
            await db.query(
              `update applications set email_to = $2, updated_at = now()
               where job_id = $1 and user_id = $3 and email_to is null`,
              [row.id, email, userId],
            );
          });
          enriched++;
        } else if (link) {
          await withUser((db) =>
            db.query("update jobs set apply_url = $2, apply_method = 'form', updated_at = now() where id = $1 and user_id = $3", [row.id, link, userId]),
          );
        }
      } catch (error) {
        console.warn(`[warn] could not read ${row.source_url}: ${String(error)}`);
      }
      await sleep(600);
    }
    if (toEnrich.length) {
      await withUser((db) => log(db, "info", `Read ${toEnrich.length} listing pages and found ${enriched} application emails.`));
    }

    if (!geminiConfigured()) {
      await withUser((db) => log(db, "warn", "No Gemini key, so nothing was scored."));
      await notifyUser(userId, withUser, `Job Scout daily run\n${summary}\nNo AI key, so nothing was scored.`);
      return;
    }

    const feedback = await withUser(async (db) => {
      const rows = await db.query(
        `select j.title, j.company, f.verdict, f.reasons, f.note
         from feedback f join jobs j on j.id = f.job_id and j.user_id = f.user_id
         where f.user_id = $1 order by f.created_at desc limit 15`,
        [userId],
      );
      return rows.rows as FeedbackExample[];
    });

    const max = Math.max(1, Number(process.env.AI_MAX_JOBS ?? 10));
    const candidates = await withUser(async (db) => {
      const rows = await db.query(
        `select id, title, company, location, work_mode, posted_at, deadline, monthly_salary, description, source_url
         from jobs
         where user_id = $1 and status in ('new', 'review') and score is null
         order by found_at asc limit $2`,
        [userId, max],
      );
      return rows.rows as ScoreJob[];
    });

    const tally = { shortlisted: 0, review: 0, rejected: 0, failed: 0 };
    let aiUsed = 0;
    let aiCap = 0;
    let first = true;
    for (const row of candidates) {
      if (!first) await sleep(Number(process.env.AI_DELAY_MS ?? 6500));
      first = false;

      // Reserve one call before spending it, so every worker shares the budget.
      const reservation = await reserveAiCall(pool, userId, "ai_score").catch(() => null);
      if (!reservation) {
        await withUser((db) => log(db, "warn", "The AI budget could not be checked, so scoring stopped."));
        break;
      }
      aiUsed = reservation.usedToday;
      aiCap = reservation.dailyCap;
      if (!reservation.allowed) {
        await withUser((db) => log(db, "warn", reservation.reason ?? "The AI budget is used up."));
        break;
      }
      const warning = budgetWarning(reservation.usedToday, reservation.dailyCap);
      if (warning) await withUser((db) => log(db, "warn", warning));

      try {
        const verdict = await gemini.judge({ job: row, prefs, feedback });

        const reasons = [
          ...(verdict.closed ? ["The advert looks closed"] : []),
          ...(verdict.scam ? ["Looks like a scam"] : []),
          ...verdict.reasons,
        ];
        const status: "shortlisted" | "review" | "rejected" =
          verdict.scam || verdict.closed
            ? "rejected"
            : verdict.score >= prefs.minScore
              ? "shortlisted"
              : verdict.score >= 40
                ? "review"
                : "rejected";

        const title =
          verdict.title && (!roleMatches(row.title, prefs.roles) || /recruitment|positions/i.test(row.title))
            ? verdict.title
            : row.title;
        const company = row.company === "Unknown employer" && verdict.company ? verdict.company : row.company;
        const location = row.location || verdict.location || null;
        const workMode = row.workMode || (verdict.workMode === "Unknown" ? null : verdict.workMode);

        await withUser((db) =>
          db.query(
            `update jobs set
               title = $2, company = $3, location = $4, work_mode = $5,
               monthly_salary = coalesce(monthly_salary, $6),
               deadline = coalesce(deadline, $7::date),
               score = $8, score_reasons = $9, status = $10, reject_reasons = $11,
               raw = raw || $12::jsonb, updated_at = now()
             where id = $1 and user_id = $13`,
            [
              row.id,
              title,
              company,
              location,
              workMode,
              verdict.monthlySalaryNaira,
              verdict.deadline,
              verdict.score,
              JSON.stringify({ reasons, level: verdict.level, jobType: verdict.jobType, provider: gemini.name }),
              status,
              status === "rejected" ? reasons : [],
              JSON.stringify({ ai: verdict }),
              userId,
            ],
          ),
        );
        tally[status]++;
      } catch (error) {
        await releaseAiCall(pool, reservation.reservationId);
        tally.failed++;
        if (error instanceof AiDailyLimitError) {
          await withUser((db) => log(db, "warn", error.message));
          break;
        }
        console.warn(`[warn] scoring ${row.title} failed: ${String(error)}`);
      }
    }

    await withUser((db) =>
      candidates.length === 0
        ? log(db, "info", "No new jobs to score.")
        : log(
            db,
            tally.failed === candidates.length ? "error" : "info",
            `Gemini scored ${candidates.length - tally.failed} of ${candidates.length} jobs: ${tally.shortlisted} shortlisted, ${tally.review} to review, ${tally.rejected} rejected${tally.failed ? `, ${tally.failed} failed` : ""}.`,
            tally,
          ),
    );
    {
      const lines = [
        "Job Scout daily run",
        summary,
        `Gemini: ${tally.shortlisted} shortlisted, ${tally.review} to review, ${tally.rejected} rejected, ${tally.failed} failed.`,
      ];
      if (aiCap > 0) lines.push(`AI budget today: ${aiUsed} of ${aiCap} calls.`);
      if (failures.length) lines.push(`Problems:\n${failures.join("\n")}`);
      await notifyUser(userId, withUser, lines.join("\n"));
    }
  } finally {
    await pool.end();
  }
}

// The CLI keeps working for one user. The daemon imports runScanForUser instead.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const userId = process.env.SCOUT_USER_ID;
  if (!userId) throw new Error("Set SCOUT_USER_ID to the auth user id.");
  await runScanForUser(userId);
}
