// Sends approved applications automatically, only after the gates in the brief are met.
// Runs for one user so the worker can serve many accounts.
import { pathToFileURL } from "node:url";
import { Pool, type PoolClient } from "pg";
import type { ApplicationDraft } from "../functions/api/lib/tailor";
import { sendForUser } from "../functions/api/lib/email";
import { renderCv } from "../functions/api/lib/pdf";
import type { Preferences } from "../src/types";
import { mergePreferences } from "../shared/preferences";
import { notifyUser } from "./notify";

try {
  process.loadEnvFile(".env.local");
} catch {
  // CI passes values in the environment.
}

export async function runAutoSendForUser(userId: string): Promise<{ sent: number; failed: number; note: string }> {
  const connectionString = process.env.SCOUT_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set the database URL.");

  const pool = new Pool({ connectionString, max: 1 });
  pool.on("error", (error) => console.error("Database pool error:", error.message));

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

  const today = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
  let sent = 0;
  let failed = 0;
  let note = "";

  try {
  const gate = await withUser(async (db) => {
    const prefs = mergePreferences((await db.query("select data from preferences")).rows[0].data);
    const settings = (await db.query("select paused, auto_send_enabled, approvals_count, test_mode, test_email, daily_send_date, daily_send_count from settings")).rows[0];
    if (!settings) return { stop: "No settings row." };
    if (settings.paused) return { stop: "Everything is paused." };
    if (!settings.auto_send_enabled) return { stop: "Auto-send is off." };
    if (settings.approvals_count < 20) return { stop: `Only ${settings.approvals_count} of 20 approvals.` };
    const sender = await db.query(
      "select 1 from integrations where user_id = $1 and provider in ('gmail','smtp') and status = 'connected' limit 1",
      [userId],
    );
    if (!sender.rows[0]) return { stop: "Connect your email or SMTP first." };

    const sentToday = settings.daily_send_date && String(settings.daily_send_date).slice(0, 10) === today ? settings.daily_send_count : 0;
    const remaining = Math.max(0, prefs.dailyCap - sentToday);
    if (remaining === 0) return { stop: "Daily limit reached." };

    const rows = await db.query(
      `select a.id, a.cv, a.cover_letter, a.email_to, a.email_subject, a.email_body, a.cv_file_id,
              j.title, j.company, j.description, j.source_url, j.posted_at, j.deadline, j.score
       from applications a join jobs j on j.id = a.job_id and j.user_id = a.user_id
       where a.user_id = $1
         and a.status = 'approved'
         and a.error is null
         and coalesce(a.cv->'truth'->>'supported', 'true') <> 'false'
         and j.score is not null and j.score >= $2
         and j.posted_at is not null
         and (j.deadline is null or j.deadline >= $3::date)
         and not exists (select 1 from questions q where q.job_id = j.id and q.status = 'open')
       order by j.score desc
       limit $4`,
      [userId, prefs.minScore, today, remaining],
    );
    return { prefs, settings, rows: rows.rows };
  });

  if ("stop" in gate) {
    note = gate.stop ?? "";
  } else {
    for (const row of gate.rows) {
      const risky = /(expected\s+(monthly\s+)?pay|salary\s+expectation|expect(?:ing)?\s+(?:a\s+)?(?:monthly\s+)?(?:pay|salary)|(?:start|resume|available)[^.!?]{0,30}\b(?:in|within)\s+\d+\s+days)/i;
      if (risky.test(`${row.email_subject ?? ""} ${row.email_body ?? ""} ${row.cover_letter ?? ""}`)) {
        failed++;
        await withUser((db) =>
          db.query("update applications set error = $3, updated_at = now() where id = $1 and user_id = $2", [
            row.id,
            userId,
            "Draft mentions pay or a delayed start. Prepare it again.",
          ]),
        );
        continue;
      }
      if (!row.email_subject?.trim() || !row.email_body?.trim()) {
        failed++;
        await withUser((db) =>
          db.query("update applications set error = $3, updated_at = now() where id = $1 and user_id = $2", [
            row.id,
            userId,
            "This draft has no email text. Prepare it again.",
          ]),
        );
        continue;
      }
      const to = gate.settings.test_mode ? (gate.settings.test_email ?? gate.prefs.email) : row.email_to;
      const boardAddress = /@(myjobmag|hotnigerianjobs|jobberman|indeed|linkedin|glassdoor)\.com$/i.test(String(to ?? ""));
      const validAddress = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to ?? ""));
      const ownAddress = !gate.settings.test_mode && String(to ?? "").toLowerCase() === String(gate.prefs.email).toLowerCase();
      if (!to || !validAddress || boardAddress || ownAddress) {
        failed++;
        await withUser((db) =>
          db.query("update applications set error = $2, updated_at = now() where id = $1 and user_id = $3", [
            row.id,
            "The recipient address was not safe, so nothing was sent.",
            userId,
          ]),
        );
        continue;
      }
      if (!gate.settings.test_mode) {
        const listing = `${row.title} ${row.description} ${row.source_url}`.toLowerCase();
        if (!row.email_to || !listing.includes(String(row.email_to).toLowerCase())) {
          failed++;
          continue;
        }
      }
      const claimed = await withUser(async (db) => {
        const claim = await db.query("update applications set status = 'sending', send_key = gen_random_uuid()::text, updated_at = now() where id = $1 and user_id = $2 and status = 'approved' returning id", [row.id, userId]);
        return Boolean(claim.rows[0]);
      });
      if (!claimed) continue;

      try {
        const draft: ApplicationDraft = {
          cv: row.cv,
          coverLetter: row.cover_letter ?? "",
          emailSubject: row.email_subject ?? `Application for ${row.title}`,
          emailBody: row.email_body ?? "",
        };
        const pdf = await renderCv(draft, gate.prefs);
        await sendForUser(pool, userId, {
          to,
          replyTo: gate.prefs.email,
          subject: gate.settings.test_mode ? `[TEST] ${draft.emailSubject}` : draft.emailSubject,
          body: draft.emailBody,
          attachment: { fileName: `${gate.prefs.fullName || "Applicant"} CV ${draft.cv.headline || "Role"}.pdf`, content: pdf },
        });
        await withUser(async (db) => {
          await db.query("update applications set status = 'sent', sent_at = now(), sent_to = $3, error = null, updated_at = now() where id = $1 and user_id = $2", [row.id, userId, to]);
          await db.query(
            `update settings set daily_send_date = $2::date,
               daily_send_count = case when daily_send_date = $2::date then daily_send_count + 1 else 1 end,
               updated_at = now()
             where user_id = $1`,
            [userId, today],
          );
        });
        sent++;
      } catch (error) {
        failed++;
        console.error("auto-send failed", error);
        await withUser((db) =>
          db.query("update applications set status = 'approved', error = $3, updated_at = now() where id = $1 and user_id = $2", [
            row.id,
            userId,
            "The application email could not be sent. Check your email connection.",
          ]),
        );
      }
    }
  }
} finally {
  if (sent > 0 || failed > 0) {
    const text = `Job Scout auto-send\nSent: ${sent}. Failed: ${failed}.${note ? `\n${note}` : ""}`;
    await notifyUser(userId, withUser, text);
  }
  console.log(`auto-send finished: sent ${sent}, failed ${failed}${note ? `, ${note}` : ""}`);
    await pool.end();
  }
  return { sent, failed, note };
}

// The CLI keeps working for one user. The daemon imports runAutoSendForUser.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const userId = process.env.SCOUT_USER_ID;
  if (!userId) throw new Error("Set SCOUT_USER_ID to the auth user id.");
  await runAutoSendForUser(userId);
}
