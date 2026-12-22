// Works through the form-filling queue. It fills and, only after your approval, submits.
// Runs for one user so the worker can serve many accounts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Pool, type PoolClient } from "pg";
import { answerKey } from "../functions/api/lib/answers";
import { renderCv } from "../functions/api/lib/pdf";
import type { Preferences } from "../src/types";
import { mergePreferences } from "../shared/preferences";
import { fillApplicationForm } from "./form-fill";
import { sendTelegramPhotoTo, sendTelegramTo } from "../functions/api/lib/telegram";
import { notifyUser } from "./notify";

try {
  process.loadEnvFile(".env.local");
} catch {
  // CI passes values in the environment.
}

export async function runApplyForUser(userId: string): Promise<{ filled: number; submitted: number; blocked: number; failed: number }> {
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

  const counts = { filled: 0, submitted: 0, blocked: 0, failed: 0 };

  try {
  const tasks = await withUser(async (db) => {
    const rows = await db.query(
      `select t.id, t.status, t.job_id, j.title, j.company, j.source, j.apply_url, j.source_url,
              a.cv, a.cover_letter, a.email_subject, a.email_body, p.data as prefs
       from apply_tasks t
       join jobs j on j.id = t.job_id and j.user_id = t.user_id
       join applications a on a.id = t.application_id
       join preferences p on p.user_id = t.user_id
       where t.user_id = $1 and t.status in ('queued', 'approved')
       order by t.created_at limit 5`,
      [userId],
    );
    return rows.rows;
  });

  for (const task of tasks) {
    const submit = task.status === "approved";
    const savedAnswers = await withUser(async (db) => {
      const rows = await db.query(
        `select answer_key as "answerKey", question, answer from saved_answers where user_id = $1`,
        [userId],
      );
      return rows.rows;
    });
    const claimed = await withUser(async (db) => {
      const row = await db.query(
        `update apply_tasks set status = $3, screenshot = null, updated_at = now()
         where id = $1 and user_id = $2 and status = $4 returning id`,
        [task.id, userId, submit ? "submitting" : "running", task.status],
      );
      return Boolean(row.rows[0]);
    });
    if (!claimed) continue;

    const prefs = mergePreferences(task.prefs);
    let cvPath = "";
    try {
      const pdf = await renderCv(
        { cv: task.cv, coverLetter: task.cover_letter ?? "", emailSubject: task.email_subject ?? "", emailBody: task.email_body ?? "" },
        prefs,
      );
      cvPath = path.join(os.tmpdir(), `jobscout-${task.id}.pdf`);
      fs.writeFileSync(cvPath, pdf);

      const result = await fillApplicationForm({
        // Deep links (tg://, mailto:) cannot be opened in a browser.
        url: /^https?:/i.test(task.apply_url ?? "") ? task.apply_url : task.source_url,
        prefs,
        draft: { coverLetter: task.cover_letter ?? "" },
        cvPath,
        allowSubmit: submit,
        savedAnswers,
      });

      if (result.status === "email" && result.email) {
        counts.blocked++;
        await withUser(async (db) => {
          await db.query(
            `update jobs set apply_email = $2, apply_method = 'email',
               description = description || $3, updated_at = now()
             where id = $1 and user_id = $4`,
            [task.job_id, result.email, `\n\nApplication contact from the listing page: ${result.email}`, userId],
          );
          await db.query(
            `update applications set email_to = $2, updated_at = now()
             where job_id = $1 and user_id = $3 and email_to is null`,
            [task.job_id, result.email, userId],
          );
          await db.query(
            `update apply_tasks set status = 'blocked', screenshot = $3, report = $2::jsonb, updated_at = now() where id = $1`,
            [
              task.id,
              JSON.stringify({ reason: `This listing asks for an email application. I saved ${result.email} to the job.`, url: result.url }),
              result.screenshot ?? null,
            ],
          );
        });
        continue;
      }

      const status = result.status === "blocked" ? "blocked" : result.submitted ? "submitted" : "filled";
      counts[status === "submitted" ? "submitted" : status === "blocked" ? "blocked" : "filled"]++;
      await withUser(async (db) => {
        await db.query("update apply_tasks set status = $2, report = $3::jsonb, screenshot = $4, updated_at = now() where id = $1", [
          task.id,
          status,
          JSON.stringify({
            reason: result.reason,
            url: result.url,
            submitted: result.submitted,
            filled: result.filled,
            skipped: result.skipped,
            pageText: result.pageText,
            trace: result.trace,
          }),
          result.screenshot ?? null,
        ]);
        if (status === "submitted") {
          await db.query(
            "update applications set status = 'sent', sent_at = now(), sent_to = 'form', error = null, updated_at = now() where id = $1 and user_id = $2",
            [task.application_id, userId],
          );
        }
        // Save anything the form asked that we could not answer truthfully.
        const asked = (result.skipped ?? []).filter((item) => item.reason === "Needs your answer" && item.question);
        for (const item of asked) {
          const key = answerKey(item.question ?? "");
          if (!key) continue;
          const context = [
            [task.title, task.company].filter(Boolean).join(" at "),
            item.options?.length ? `Options: ${item.options.join(", ")}` : "",
          ]
            .filter(Boolean)
            .join(". ");
          await db.query(
            `insert into questions (user_id, job_id, question, context, answer_key)
             select $1, $2, $3, $4, $5
             where not exists (
               select 1 from questions q
               where q.user_id = $1 and q.job_id is not distinct from $2 and q.answer_key = $5 and q.status = 'open'
             )`,
            [userId, task.job_id, item.question, context, key],
          );
        }
      });
      // Ask for approval with the screenshot, before anything is submitted.
      if (status === "filled" && !submit) {
        const chatId = await withUser(async (db) => {
          const row = await db.query(
            "select external_id from integrations where user_id = $1 and provider = 'telegram' and status = 'connected' limit 1",
            [userId],
          );
          return (
            (row.rows[0]?.external_id as string | undefined) ??
            (userId === process.env.SCOUT_USER_ID ? process.env.TELEGRAM_CHAT_ID ?? null : null)
          );
        });
        if (chatId) {
          const caption = `Form filled: ${task.title} at ${task.company}. Check it, then approve or skip.`;
          const buttons = [
            [
              { text: "Approve and submit", data: `task:approve:${task.id}` },
              { text: "Skip", data: `task:skip:${task.id}` },
            ],
          ];
          const send = result.screenshot
            ? sendTelegramPhotoTo(chatId, result.screenshot, caption, buttons)
            : sendTelegramTo(chatId, caption, buttons);
          await send.catch((error) => console.error("telegram form notice failed", error));
        }
      }
    } catch (error) {
      counts.failed++;
      await withUser((db) =>
        db.query("update apply_tasks set status = 'failed', report = $2::jsonb, updated_at = now() where id = $1", [
          task.id,
          JSON.stringify({ reason: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300) }),
        ]),
      );
    } finally {
      if (cvPath) fs.rmSync(cvPath, { force: true });
    }
  }
  } finally {
    if (counts.filled + counts.submitted + counts.blocked + counts.failed > 0) {
      await notifyUser(
        userId,
        withUser,
        `Job Scout forms\nFilled: ${counts.filled}. Submitted after approval: ${counts.submitted}. Blocked: ${counts.blocked}. Failed: ${counts.failed}.`,
      );
    }
    console.log(`forms finished: ${JSON.stringify(counts)}`);
    await pool.end();
  }
  return counts;
}

// The CLI keeps working for one user. The daemon imports runApplyForUser.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const userId = process.env.SCOUT_USER_ID;
  if (!userId) throw new Error("Set SCOUT_USER_ID to the auth user id.");
  await runApplyForUser(userId);
}
