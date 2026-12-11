import { Hono } from "hono";
import { Pool, type PoolClient } from "pg";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { attachDatabasePool } from "@neon/functions";
import { classifyApplyLink } from "./lib/apply-kind";
import { answerKey } from "./lib/answers";
import { cvFileName, renderCv } from "./lib/pdf";
import { sendMail } from "./lib/mail";
import { answerCallback, editTelegram, sendTelegram, telegramConfigured } from "./lib/telegram";
import { generateApplication, verifyTruth, type JobInput } from "./lib/tailor";

const ORIGINS = (process.env.APP_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const pool = new Pool({ connectionString: process.env.APP_DATABASE_URL, max: 5 });
pool.on("error", (error) => console.error("Database pool error:", error.message));
attachDatabasePool(pool);

const s3 = new S3Client({ forcePathStyle: true });
const BUCKET = "cvs";
const MAX_PDF_BYTES = 5 * 1024 * 1024;

const jwks = createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL!));
const issuer = new URL(process.env.NEON_AUTH_BASE_URL!).origin;

type AppEnv = { Variables: { claims: Claims } };

const app = new Hono<AppEnv>();

function corsHeaders(origin: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-file-name, x-cv-pages",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (origin && ORIGINS.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  const headers = corsHeaders(origin);
  if (c.req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  await next();
  for (const [k, v] of Object.entries(headers)) c.res.headers.set(k, v);
});

async function updateApplicationStatus(db: PoolClient, userId: string, applicationId: string, status: string) {
  const prior = await db.query("select status, approved_at from applications where id = $1 and user_id = $2 for update", [applicationId, userId]);
  if (!prior.rows[0]) return null;
  const updated = await db.query(
    `update applications set status = $3,
       approved_at = case when $3 = 'approved' then coalesce(approved_at, now()) else approved_at end,
       updated_at = now()
     where id = $1 and user_id = $2 returning id, status, updated_at`,
    [applicationId, userId, status],
  );
  // Only a first approval counts toward unlocking auto-send.
  if (status === "approved" && !prior.rows[0].approved_at) {
    await db.query("update settings set approvals_count = approvals_count + 1, updated_at = now() where user_id = $1", [userId]);
  }
  return updated.rows[0];
}

type Claims = { sub: string; email?: string };

/** A YYYY-MM-DD day from a date string, timestamp or Date object. */
function day(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const found = String(value).match(/\d{4}-\d{2}-\d{2}/);
  return found ? found[0] : null;
}

async function authenticate(header: string | undefined): Promise<Claims | null> {
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  try {
    const { payload } = await jwtVerify(header.slice(7), jwks, { issuer });
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    return { sub: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
  } catch {
    return null;
  }
}

app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/telegram/webhook") return next();
  const claims = await authenticate(c.req.header("authorization"));
  if (!claims) return c.json({ error: "Unauthorized" }, 401);
  c.set("claims", claims);
  await next();
});

async function withUser<T>(userId: string, fn: (db: PoolClient) => Promise<T>): Promise<T> {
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

app.get("/health", (c) => c.json({ ok: true }));

app.get("/api/me", (c) => {
  const claims = c.get("claims");
  return c.json({ userId: claims.sub, email: claims.email ?? null });
});

app.get("/api/state", async (c) => {
  const id = c.get("claims").sub;
  const state = await withUser(id, async (db) => {
    await db.query("insert into settings (user_id) values ($1) on conflict (user_id) do nothing", [id]);
    const prefs = await db.query("select data from preferences where user_id = $1", [id]);
    const settings = await db.query(
      "select paused, test_mode, test_email, auto_send_enabled, approvals_count, daily_send_date, daily_send_count from settings where user_id = $1",
      [id],
    );
    const cv = await db.query(
      "select id, bucket, object_key, file_name, size_bytes, sha256, uploaded_at from cv_files where user_id = $1 and is_current limit 1",
      [id],
    );
    const questions = await db.query(
      `select q.id, q.job_id, q.question, q.context, q.answer_key, q.created_at,
              j.title as job_title, j.company as company
       from questions q
       left join jobs j on j.id = q.job_id and j.user_id = q.user_id
       where q.user_id = $1 and q.status = 'open'
       order by q.created_at desc
       limit 50`,
      [id],
    );
    return {
      preferences: prefs.rows[0]?.data ?? null,
      settings: settings.rows[0] ?? null,
      cv: cv.rows[0] ?? null,
      questions: questions.rows,
    };
  });

  let cvUrl: string | null = null;
  if (state.cv) {
    cvUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: state.cv.bucket, Key: state.cv.object_key }),
      { expiresIn: 600 },
    );
  }
  return c.json({ ...state, cvUrl });
});

app.get("/api/questions", async (c) => {
  const id = c.get("claims").sub;
  const questions = await withUser(id, (db) =>
    db.query(
      `select q.id, q.job_id, q.question, q.context, q.answer_key, q.created_at,
              j.title as job_title, j.company as company
       from questions q
       left join jobs j on j.id = q.job_id and j.user_id = q.user_id
       where q.user_id = $1 and q.status = 'open'
       order by q.created_at desc
       limit 50`,
      [id],
    ),
  );
  return c.json({ questions: questions.rows });
});

app.post("/api/questions/:questionId/answer", async (c) => {
  const id = c.get("claims").sub;
  const questionId = c.req.param("questionId");
  const body = await c.req.json<{ answer?: string }>().catch(() => null);
  const answer = body?.answer?.trim() ?? "";
  if (!answer) return c.json({ error: "Type an answer first." }, 400);
  if (answer.length > 2000) return c.json({ error: "That answer is too long." }, 400);

  const saved = await withUser(id, async (db) => {
    const found = await db.query(
      "select id, job_id, question, answer_key from questions where id = $1 and user_id = $2",
      [questionId, id],
    );
    const question = found.rows[0];
    if (!question) return null;
    const key = (question.answer_key as string | null) ?? answerKey(question.question);

    await db.query(
      `update questions set status = 'answered', answer = $3, answered_at = now()
       where user_id = $1 and answer_key = $2 and status = 'open'`,
      [id, key, answer],
    );
    await db.query(
      `insert into saved_answers (user_id, answer_key, question, answer, updated_at)
       values ($1, $2, $3, $4, now())
       on conflict (user_id, answer_key) do update
       set answer = excluded.answer, question = excluded.question, updated_at = now()`,
      [id, key, question.question, answer],
    );

    let requeued = 0;
    if (question.job_id) {
      const tasks = await db.query(
        `update apply_tasks set status = 'queued', updated_at = now()
         where user_id = $1 and job_id = $2 and status in ('blocked', 'filled', 'failed')
         returning id`,
        [id, question.job_id],
      );
      requeued = tasks.rowCount ?? 0;
    }
    return { requeued };
  });

  if (!saved) return c.json({ error: "That question is no longer open." }, 404);
  return c.json({ ok: true, requeued: saved.requeued });
});

app.put("/api/preferences", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ preferences?: Record<string, unknown> }>().catch(() => null);
  if (!body?.preferences || typeof body.preferences !== "object") {
    return c.json({ error: "Expected a preferences object" }, 400);
  }
  const prefs = { ...body.preferences };
  const age = Number(prefs.maxAgeDays);
  prefs.maxAgeDays = Number.isFinite(age) ? Math.min(Math.max(Math.round(age), 1), 14) : 14;
  const cap = Number(prefs.dailyCap);
  prefs.dailyCap = Number.isFinite(cap) ? Math.min(Math.max(Math.round(cap), 1), 50) : 10;
  const score = Number(prefs.minScore);
  prefs.minScore = Number.isFinite(score) ? Math.min(Math.max(Math.round(score), 0), 100) : 70;

  await withUser(id, (db) =>
    db.query(
      `insert into preferences (user_id, data, updated_at) values ($1, $2::jsonb, now())
       on conflict (user_id) do update set data = excluded.data, updated_at = now()`,
      [id, JSON.stringify(prefs)],
    ),
  );
  return c.json({ ok: true, preferences: prefs });
});

app.patch("/api/settings", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) return c.json({ error: "Expected a settings object" }, 400);

  const bool = (camel: string, snake: string) => {
    const value = body[camel] ?? body[snake];
    return typeof value === "boolean" ? value : null;
  };
  const paused = bool("paused", "paused");
  const testMode = bool("testMode", "test_mode");
  const testEmail = typeof body.testEmail === "string" ? body.testEmail : typeof body.test_email === "string" ? body.test_email : null;
  const autoSend = bool("autoSendEnabled", "auto_send_enabled");

  const row = await withUser(id, async (db) => {
    await db.query("insert into settings (user_id) values ($1) on conflict (user_id) do nothing", [id]);
    const r = await db.query(
      `update settings set
         paused = coalesce($2, paused),
         test_mode = coalesce($3, test_mode),
         test_email = coalesce($4, test_email),
         auto_send_enabled = coalesce($5, auto_send_enabled),
         updated_at = now()
       where user_id = $1
       returning paused, test_mode, test_email, auto_send_enabled, approvals_count, daily_send_date, daily_send_count`,
      [id, paused, testMode, testEmail, autoSend],
    );
    return r.rows[0];
  });
  return c.json({ ok: true, settings: row });
});

app.post("/api/cv/upload", async (c) => {
  const id = c.get("claims").sub;
  const contentType = c.req.header("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/pdf")) {
    return c.json({ error: "Upload a PDF file" }, 400);
  }
  const fileName = decodeURIComponent(c.req.header("x-file-name") ?? "cv.pdf");
  if (!/\.pdf$/i.test(fileName)) {
    return c.json({ error: "Upload a PDF file" }, 400);
  }
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > MAX_PDF_BYTES) {
    return c.json({ error: "PDF must be under 5 MB" }, 400);
  }
  const pagesHeader = Number(c.req.header("x-cv-pages") ?? 0);
  const pages = Number.isFinite(pagesHeader) ? Math.max(0, Math.round(pagesHeader)) : 0;
  const key = `${id}/${crypto.randomUUID()}.pdf`;

  const digest = await crypto.subtle.digest("SHA-256", body);
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");

  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: Buffer.from(body),
      ContentType: "application/pdf",
      ContentLength: body.byteLength,
    }),
  );

  const row = await withUser(id, async (db) => {
    await db.query("update cv_files set is_current = false where user_id = $1 and is_current", [id]);
    const inserted = await db.query(
      `insert into cv_files (user_id, bucket, object_key, file_name, size_bytes, sha256, is_current)
       values ($1, $2, $3, $4, $5, $6, true)
       returning id, file_name, object_key, size_bytes, sha256, uploaded_at`,
      [id, BUCKET, key, fileName, body.byteLength, sha256],
    );
    await db.query(
      `insert into preferences (user_id, data) values ($1, $2::jsonb)
       on conflict (user_id) do update set data = preferences.data || excluded.data, updated_at = now()`,
      [id, JSON.stringify({ cvName: fileName, cvPages: pages })],
    );
    return inserted.rows[0];
  });
  return c.json({ ok: true, cv: row });
});

app.delete("/api/cv", async (c) => {
  const id = c.get("claims").sub;
  const current = await withUser(id, async (db) => {
    const r = await db.query("select id, object_key from cv_files where user_id = $1 and is_current limit 1", [id]);
    const found = r.rows[0] ?? null;
    if (found) {
      await db.query("delete from cv_files where id = $1 and user_id = $2", [found.id, id]);
      await db.query(
        `insert into preferences (user_id, data) values ($1, $2::jsonb)
         on conflict (user_id) do update set data = preferences.data || excluded.data, updated_at = now()`,
        [id, JSON.stringify({ baseCv: "", cvName: "", cvPages: 0 })],
      );
    }
    return found;
  });
  if (current) {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: current.object_key })).catch(() => {});
  }
  return c.json({ ok: true });
});

app.get("/api/jobs", async (c) => {
  const id = c.get("claims").sub;
  const rows = await withUser(id, (db) =>
    db.query(
      `select j.id, j.source, j.source_url, j.title, j.company, j.location, j.work_mode, j.posted_at, j.deadline,
              j.monthly_salary, j.status, j.reject_reasons, j.score, j.score_reasons,
              j.apply_method, j.apply_email, j.apply_url, j.found_at,
              f.verdict as feedback_verdict, f.reasons as feedback_reasons, f.note as feedback_note,
              a.id as application_id, a.status as application_status, a.error as application_error,
              a.cover_letter, a.email_subject, a.email_body, a.cv_file_id
       from jobs j
       left join feedback f on f.job_id = j.id and f.user_id = j.user_id
       left join applications a on a.job_id = j.id and a.user_id = j.user_id
       where j.user_id = $1 and j.status in ('new', 'review', 'shortlisted')
         and (j.posted_at is null or j.posted_at >= current_date - 14)
         and not exists (
           select 1 from applications done
           where done.job_id = j.id and done.user_id = j.user_id
             and done.status in ('sent', 'replied', 'interview', 'offer', 'rejected')
         )
         and not exists (
           select 1 from feedback hidden
           where hidden.job_id = j.id and hidden.user_id = j.user_id and hidden.verdict = 'no'
         )
       order by (j.found_at > now() - interval '1 day') desc, j.score desc nulls last, j.posted_at desc nulls last, j.found_at desc
       limit 60`,
      [id],
    ),
  );
  return c.json({ jobs: rows.rows });
});

app.post("/api/feedback", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req
    .json<{ jobId?: string; verdict?: string; reasons?: string[]; note?: string }>()
    .catch(() => null);
  if (!body?.jobId || (body.verdict !== "good" && body.verdict !== "no")) {
    return c.json({ error: "Expected a jobId and a verdict of good or no" }, 400);
  }
  const reasons = Array.isArray(body.reasons) ? body.reasons.filter((r) => typeof r === "string").slice(0, 10) : [];
  const note = typeof body.note === "string" ? body.note.slice(0, 1000) : "";
  await withUser(id, (db) =>
    db.query(
      `insert into feedback (user_id, job_id, verdict, reasons, note) values ($1, $2, $3, $4, $5)
       on conflict (user_id, job_id) do update set
         verdict = excluded.verdict, reasons = excluded.reasons, note = excluded.note, created_at = now()`,
      [id, body.jobId, body.verdict, reasons, note],
    ),
  );
  return c.json({ ok: true });
});

app.post("/api/applications/prepare", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ jobId?: string }>().catch(() => null);
  if (!body?.jobId) return c.json({ error: "Expected a jobId" }, 400);

  const loaded = await withUser(id, async (db) => {
    const job = await db.query(
      `select id, title, company, location, work_mode, posted_at, deadline, monthly_salary, description, source_url, apply_email
       from jobs where id = $1 and user_id = $2 and status in ('new', 'review', 'shortlisted')`,
      [body.jobId, id],
    );
    const prefs = await db.query("select data from preferences where user_id = $1", [id]);
    return { job: job.rows[0] ?? null, prefs: prefs.rows[0]?.data ?? null };
  });
  if (!loaded.job || !loaded.prefs) return c.json({ error: "That job was not found" }, 404);

  if (loaded.job.posted_at) {
    const posted = day(loaded.job.posted_at);
    const cutoff = new Date(Date.now() + 3_600_000 - 14 * 86_400_000).toISOString().slice(0, 10);
    if (!posted) return c.json({ error: "The posting date could not be read, so it cannot be applied to." }, 410);
    if (posted < cutoff) return c.json({ error: "This job is older than 14 days, so it cannot be applied to." }, 410);
  }

  const input: JobInput = {
    id: loaded.job.id,
    title: loaded.job.title,
    company: loaded.job.company,
    location: loaded.job.location,
    workMode: loaded.job.work_mode,
    postedAt: day(loaded.job.posted_at),
    deadline: day(loaded.job.deadline),
    monthlySalary: loaded.job.monthly_salary,
    description: loaded.job.description,
    sourceUrl: loaded.job.source_url,
    applyEmail: loaded.job.apply_email,
  };

  let draft;
  let truth;
  let pdf: Buffer;
  try {
    draft = await generateApplication(input, loaded.prefs);
    truth = await verifyTruth(draft, input, loaded.prefs);
    pdf = await renderCv(draft, loaded.prefs);
  } catch (error) {
    console.error("prepare failed", error);
    return c.json({ error: "The AI could not prepare this application. Try again in a minute." }, 502);
  }

  const fileName = cvFileName(draft.cv.headline);
  const key = `${id}/tailored/${crypto.randomUUID()}.pdf`;
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: pdf,
      ContentType: "application/pdf",
      ContentLength: pdf.byteLength,
    }),
  );

  const application = await withUser(id, async (db) => {
    const file = await db.query(
      `insert into cv_files (user_id, bucket, object_key, file_name, size_bytes, is_current)
       values ($1, $2, $3, $4, $5, false) returning id`,
      [id, BUCKET, key, fileName, pdf.byteLength],
    );
    const row = await db.query(
      `insert into applications (user_id, job_id, cv, cv_file_id, cover_letter, email_to, email_subject, email_body, status, error)
       values ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, 'draft', $9)
       on conflict (user_id, job_id) do update set
         cv = excluded.cv, cv_file_id = excluded.cv_file_id, cover_letter = excluded.cover_letter,
         email_to = excluded.email_to, email_subject = excluded.email_subject, email_body = excluded.email_body,
         status = 'draft', error = excluded.error, updated_at = now()
       returning id, status, error, cv_file_id`,
      [
        id,
        input.id,
        JSON.stringify({ ...draft.cv, truth }),
        file.rows[0].id,
        draft.coverLetter,
        input.applyEmail,
        draft.emailSubject,
        draft.emailBody,
        truth.supported ? null : truth.problems.join(" "),
      ],
    );
    return { ...row.rows[0], file_name: fileName };
  });

  if (telegramConfigured()) {
    await sendTelegram(
      `New application ready: ${input.title} at ${input.company}.\nScore ${loaded.job.score ?? "not scored"}. Approve or skip?`,
      [
        [
          { text: "Approve", data: `approve:${application.id}` },
          { text: "Skip", data: `skip:${application.id}` },
        ],
      ],
    ).catch((error) => console.warn("telegram notify failed", error));
  }

  return c.json({ application: { ...application, cover_letter: draft.coverLetter, email_subject: draft.emailSubject, email_body: draft.emailBody }, truth });
});

app.get("/api/cv-url/:fileId", async (c) => {
  const id = c.get("claims").sub;
  const fileId = c.req.param("fileId");
  const row = await withUser(id, (db) =>
    db.query("select bucket, object_key from cv_files where id = $1 and user_id = $2", [fileId, id]),
  );
  const file = row.rows[0];
  if (!file) return c.json({ error: "That file was not found" }, 404);
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: file.bucket, Key: file.object_key }), { expiresIn: 600 });
  return c.json({ url });
});

app.get("/api/channels", async (c) => {
  const id = c.get("claims").sub;
  const rows = await withUser(id, (db) =>
    db.query("select id, username, title, enabled, added_at from telegram_channels where user_id = $1 order by added_at", [id]),
  );
  return c.json({ channels: rows.rows });
});

app.post("/api/channels", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ url?: string }>().catch(() => null);
  const raw = (body?.url ?? "").trim();
  const username = raw
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?t\.me\//i, "")
    .replace(/^s\//i, "")
    .split(/[/?#]/)[0]
    .trim();
  if (!/^[A-Za-z0-9_]{4,64}$/.test(username)) {
    return c.json({ error: "Paste a public channel link like https://t.me/jobsregion" }, 400);
  }

  let title: string | null = null;
  try {
    const res = await fetch(`https://t.me/s/${encodeURIComponent(username)}`, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; JobScout/0.1; personal job search)" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return c.json({ error: "That channel is not public, or it does not exist." }, 400);
    const html = await res.text();
    const meta = html.match(/<meta property="og:title" content="([^"]*)"/i)?.[1];
    const header = html.match(/tgme_channel_info_header_title[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    title = (meta ?? header ?? "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim() || null;
  } catch {
    return c.json({ error: "Telegram could not be reached. Try again." }, 502);
  }

  const row = await withUser(id, async (db) => {
    const inserted = await db.query(
      `insert into telegram_channels (user_id, username, title) values ($1, $2, $3)
       on conflict (user_id, username) do update set enabled = true, title = coalesce(excluded.title, telegram_channels.title)
       returning id, username, title, enabled, added_at`,
      [id, username, title],
    );
    return inserted.rows[0];
  });
  return c.json({ channel: row });
});

app.patch("/api/channels/:channelId", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ enabled?: boolean }>().catch(() => null);
  if (typeof body?.enabled !== "boolean") return c.json({ error: "Expected enabled true or false" }, 400);
  const row = await withUser(id, async (db) => {
    const updated = await db.query(
      "update telegram_channels set enabled = $3 where id = $1 and user_id = $2 returning id, username, title, enabled",
      [c.req.param("channelId"), id, body.enabled],
    );
    return updated.rows[0] ?? null;
  });
  if (!row) return c.json({ error: "That channel was not found" }, 404);
  return c.json({ channel: row });
});

app.delete("/api/channels/:channelId", async (c) => {
  const id = c.get("claims").sub;
  await withUser(id, (db) =>
    db.query("delete from telegram_channels where id = $1 and user_id = $2", [c.req.param("channelId"), id]),
  );
  return c.json({ ok: true });
});

app.get("/api/applications", async (c) => {
  const id = c.get("claims").sub;
  const rows = await withUser(id, (db) =>
    db.query(
      `select a.id, a.job_id, a.status, a.error, a.email_to, a.email_subject, a.sent_at, a.approved_at, a.updated_at,
              j.title, j.company, j.source_url, j.score
       from applications a join jobs j on j.id = a.job_id and j.user_id = a.user_id
       where a.user_id = $1
       order by a.updated_at desc
       limit 100`,
      [id],
    ),
  );
  return c.json({ applications: rows.rows });
});

app.patch("/api/applications/:applicationId", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ status?: string }>().catch(() => null);
  const allowed = ["approved", "skipped", "replied", "interview", "offer", "rejected"];
  if (!body?.status || !allowed.includes(body.status)) {
    return c.json({ error: `Expected one of: ${allowed.join(", ")}` }, 400);
  }
  const row = await withUser(id, (db) => updateApplicationStatus(db, id, c.req.param("applicationId"), body.status as string));
  if (!row) return c.json({ error: "That application was not found" }, 404);
  return c.json({ application: row });
});

app.post("/api/applications/:applicationId/send", async (c) => {
  const id = c.get("claims").sub;
  const applicationId = c.req.param("applicationId");

  const loaded = await withUser(id, async (db) => {
    const row = await db.query(
      `select a.id, a.status, a.email_to, a.email_subject, a.email_body, a.cover_letter, a.cv_file_id,
              j.title, j.company, j.description, j.source_url, j.posted_at, j.deadline,
              p.data as prefs, s.paused, s.test_mode, s.test_email, s.daily_send_date, s.daily_send_count
       from applications a
       join jobs j on j.id = a.job_id and j.user_id = a.user_id
       join preferences p on p.user_id = a.user_id
       join settings s on s.user_id = a.user_id
       where a.id = $1 and a.user_id = $2`,
      [applicationId, id],
    );
    return row.rows[0] ?? null;
  });
  if (!loaded) return c.json({ error: "That application was not found" }, 404);
  if (loaded.status === "sent" || loaded.status === "sending") {
    return c.json({ error: "This application was already sent or is sending." }, 409);
  }
  if (loaded.status !== "approved") return c.json({ error: "Approve the application first." }, 400);
  if (loaded.paused) return c.json({ error: "Everything is paused. Turn the pause switch off first." }, 423);

  const today = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
  const sentToday = loaded.daily_send_date && String(loaded.daily_send_date).slice(0, 10) === today ? loaded.daily_send_count : 0;
  if (sentToday >= loaded.prefs.dailyCap) return c.json({ error: `Daily limit of ${loaded.prefs.dailyCap} reached.` }, 429);

  if (loaded.posted_at) {
    const posted = day(loaded.posted_at);
    const age = posted ? Math.round((Date.parse(today) - Date.parse(posted)) / 86_400_000) : Number.NaN;
    if (!posted || Number.isNaN(age)) return c.json({ error: "The posting date could not be read." }, 410);
    if (age > 14) return c.json({ error: "This job is older than 14 days." }, 410);
  }
  const deadline = day(loaded.deadline);
  if (deadline && deadline < today) {
    return c.json({ error: "The deadline has passed." }, 410);
  }
  if (/rotic/i.test(loaded.company)) return c.json({ error: "That employer is blocked." }, 403);

  const risky = /(expected\s+(monthly\s+)?pay|salary\s+expectation|expect(?:ing)?\s+(?:a\s+)?(?:monthly\s+)?(?:pay|salary)|(?:start|resume|available)[^.!?]{0,30}\b(?:in|within)\s+\d+\s+days)/i;
  if (risky.test(`${loaded.email_subject ?? ""} ${loaded.email_body ?? ""} ${loaded.cover_letter ?? ""}`)) {
    return c.json({ error: "This draft mentions pay or a delayed start. Prepare the application again first." }, 400);
  }

  const to = loaded.test_mode ? (loaded.test_email ?? loaded.prefs.email) : loaded.email_to;
  if (!to) return c.json({ error: "No employer email address was found in this listing." }, 400);
  const boardAddress = /@(myjobmag|hotnigerianjobs|jobberman|indeed|linkedin|glassdoor)\.com$/i.test(String(to));
  const validAddress = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to));
  if (!validAddress) return c.json({ error: `That address does not look valid: ${to}` }, 400);
  if (boardAddress) return c.json({ error: `That address belongs to a job board, not an employer: ${to}` }, 400);
  if (!loaded.test_mode && String(to).toLowerCase() === String(loaded.prefs.email).toLowerCase()) {
    return c.json({ error: "That is your own address, not the employer's." }, 400);
  }
  if (!loaded.test_mode) {
    const listing = `${loaded.title} ${loaded.description} ${loaded.source_url}`.toLowerCase();
    if (!listing.includes(String(loaded.email_to).toLowerCase())) {
      return c.json(
        { error: `The saved email (${loaded.email_to}) is not recorded in the listing text, so nothing was sent.` },
        400,
      );
    }
  }

  const claimed = await withUser(id, async (db) => {
    const row = await db.query(
      `update applications set status = 'sending', send_key = gen_random_uuid()::text, updated_at = now()
       where id = $1 and user_id = $2 and status = 'approved' returning id`,
      [applicationId, id],
    );
    return row.rows[0] ?? null;
  });
  if (!claimed) return c.json({ error: "This application changed. Reload and try again." }, 409);

  try {
    const file = await withUser(id, async (db) => {
      if (!loaded.cv_file_id) return null;
      const row = await db.query("select bucket, object_key, file_name from cv_files where id = $1 and user_id = $2", [loaded.cv_file_id, id]);
      return row.rows[0] ?? null;
    });
    let attachment: { fileName: string; content: Buffer } | undefined;
    if (file) {
      const object = await s3.send(new GetObjectCommand({ Bucket: file.bucket, Key: file.object_key }));
      const bytes = await object.Body?.transformToByteArray();
      if (bytes) attachment = { fileName: file.file_name, content: Buffer.from(bytes) };
    }

    const sent = await sendMail({
      from: loaded.prefs.email,
      to,
      subject: loaded.test_mode ? `[TEST] ${loaded.email_subject ?? `Application for ${loaded.title}`}` : (loaded.email_subject ?? `Application for ${loaded.title}`),
      body: loaded.email_body ?? "",
      attachment,
    });

    await withUser(id, async (db) => {
      await db.query("update applications set status = 'sent', sent_at = now(), sent_to = $3, error = null, updated_at = now() where id = $1 and user_id = $2", [applicationId, id, to]);
      await db.query(
        `update settings set
           daily_send_date = $2::date,
           daily_send_count = case when daily_send_date = $2::date then daily_send_count + 1 else 1 end,
           updated_at = now()
         where user_id = $1`,
        [id, today],
      );
    });
    return c.json({ ok: true, to, testMode: Boolean(loaded.test_mode), gmailId: sent.id });
  } catch (error) {
    await withUser(id, (db) =>
      db.query("update applications set status = 'approved', error = $3, updated_at = now() where id = $1 and user_id = $2", [
        applicationId,
        id,
        error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500),
      ]),
    );
    console.error("send failed", error);
    return c.json({ error: error instanceof Error ? error.message : "The email could not be sent." }, 502);
  }
});

interface TelegramUpdate {
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat?: { id?: number }; message_id?: number; text?: string };
  };
  message?: { chat?: { id?: number }; text?: string };
}

app.post("/api/telegram/webhook", async (c) => {
  if (!telegramConfigured()) return c.json({ ok: false }, 503);
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || c.req.header("x-telegram-bot-api-secret-token") !== secret) return c.json({ ok: false }, 401);

  const update = await c.req.json<TelegramUpdate>().catch(() => null);
  if (!update) return c.json({ ok: true });
  const chatId = String(update.callback_query?.message?.chat?.id ?? update.message?.chat?.id ?? "");
  if (chatId !== String(process.env.TELEGRAM_CHAT_ID)) return c.json({ ok: true });

  const userId = process.env.SCOUT_USER_ID;
  if (!userId) return c.json({ ok: false }, 503);

  if (update.callback_query) {
    const [action, applicationId] = String(update.callback_query.data ?? "").split(":");
    if ((action === "approve" || action === "skip") && applicationId) {
      const status = action === "approve" ? "approved" : "skipped";
      const row = await withUser(userId, (db) => updateApplicationStatus(db, userId, applicationId, status));
      await answerCallback(update.callback_query.id, row ? (status === "approved" ? "Approved" : "Skipped") : "Not found").catch(() => {});
      const original = String(update.callback_query.message?.text ?? "Application");
      if (update.callback_query.message?.message_id) {
        await editTelegram(chatId, update.callback_query.message.message_id, `${original}\n\n${row ? status : "not found"}`).catch(() => {});
      }
    } else {
      await answerCallback(update.callback_query.id, "Unknown action").catch(() => {});
    }
    return c.json({ ok: true });
  }

  if (update.message) {
    const text = update.message.text ?? "";
    if (/^\/scan\b/i.test(text)) {
      const started = await dispatchWorkflow("scout.yml");
      await sendTelegram(started.ok ? "Scan started. New jobs will appear shortly." : started.error ?? "The scan could not be started.").catch(() => {});
    } else {
      await sendTelegram("Job Scout is connected. Send /scan to look for jobs now. Approvals arrive here.").catch(() => {});
    }
  }
  return c.json({ ok: true });
});

app.post("/api/applications/:applicationId/mark-sent", async (c) => {
  const id = c.get("claims").sub;
  const row = await withUser(id, async (db) => {
    const updated = await db.query(
      `update applications set status = 'sent', sent_at = now(), sent_to = 'applied on the site', error = null, updated_at = now()
       where id = $1 and user_id = $2 and status in ('approved', 'draft') returning id, status, updated_at`,
      [c.req.param("applicationId"), id],
    );
    return updated.rows[0] ?? null;
  });
  if (!row) return c.json({ error: "That application was not found or is already sent." }, 404);
  return c.json({ ok: true, application: row });
});

app.get("/api/apply-tasks", async (c) => {
  const id = c.get("claims").sub;
  const rows = await withUser(id, (db) =>
    db.query(
      `select t.id, t.job_id, t.application_id, t.status, t.report, t.created_at, t.updated_at,
              j.title, j.company, j.source_url
       from apply_tasks t join jobs j on j.id = t.job_id and j.user_id = t.user_id
       where t.user_id = $1 order by t.created_at desc limit 50`,
      [id],
    ),
  );
  return c.json({ tasks: rows.rows });
});

app.post("/api/apply-tasks", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ jobId?: string }>().catch(() => null);
  if (!body?.jobId) return c.json({ error: "Expected a jobId" }, 400);

  const loaded = await withUser(id, async (db) => {
    const row = await db.query(
      `select j.id, j.source, j.source_url, j.apply_url, a.id as application_id, a.status
       from jobs j join applications a on a.job_id = j.id and a.user_id = j.user_id
       where j.id = $1 and j.user_id = $2`,
      [body.jobId, id],
    );
    return row.rows[0] ?? null;
  });
  if (!loaded) return c.json({ error: "Prepare the application first." }, 404);
  if (loaded.status !== "approved") return c.json({ error: "Approve the application first." }, 400);

  const url = loaded.apply_url ?? loaded.source_url ?? "";
  const kind = classifyApplyLink({ url, source: loaded.source });
  if (kind.key === "board") {
    return c.json(
      {
        error: `${kind.site ?? "That site"} does not allow automated applications. Open the listing, apply yourself, then mark it applied.`,
      },
      400,
    );
  }

  const task = await withUser(id, async (db) => {
    const existing = await db.query(
      "select id, status from apply_tasks where user_id = $1 and application_id = $2 and status in ('queued','running','filled','approved','submitting') order by created_at desc limit 1",
      [id, loaded.application_id],
    );
    if (existing.rows[0]) return existing.rows[0];
    const inserted = await db.query(
      "insert into apply_tasks (user_id, job_id, application_id) values ($1, $2, $3) returning id, status, created_at",
      [id, loaded.id, loaded.application_id],
    );
    return inserted.rows[0];
  });
  if (task.status === "queued") await dispatchWorkflow("apply.yml");
  return c.json({ task });
});

app.patch("/api/apply-tasks/:taskId", async (c) => {
  const id = c.get("claims").sub;
  const body = await c.req.json<{ action?: string }>().catch(() => null);
  if (body?.action !== "approve" && body?.action !== "retry") return c.json({ error: "Expected action approve or retry" }, 400);

  const row = await withUser(id, async (db) => {
    const updated =
      body.action === "approve"
        ? await db.query(
            "update apply_tasks set status = 'approved', updated_at = now() where id = $1 and user_id = $2 and status = 'filled' returning id, status",
            [c.req.param("taskId"), id],
          )
        : await db.query(
            "update apply_tasks set status = 'queued', report = null, updated_at = now() where id = $1 and user_id = $2 and status in ('blocked','failed') returning id, status",
            [c.req.param("taskId"), id],
          );
    return updated.rows[0] ?? null;
  });
  if (!row) return c.json({ error: "That task cannot do that right now." }, 400);
  return c.json({ task: row });
});

/** Starts a workflow on GitHub. Used by Scan now, the form queue and Telegram /scan. */
async function dispatchWorkflow(workflow: "scout.yml" | "apply.yml"): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return { ok: false, error: "This is not set up yet." };
  const repo = process.env.GITHUB_REPO ?? "PhrankleenTM/jobscout";
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "job-scout",
      },
      body: JSON.stringify({ ref: "main" }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.error("scan dispatch failed", res.status);
      return { ok: false, error: "The scan could not be started. Try again." };
    }
    return { ok: true };
  } catch (error) {
    console.error("scan dispatch error", error);
    return { ok: false, error: "The scan could not be started. Try again." };
  }
}

app.post("/api/scan", async (c) => {
  const result = await dispatchWorkflow("scout.yml");
  return result.ok ? c.json({ ok: true }) : c.json({ error: result.error }, 502);
});

app.get("/api/apply-tasks/:taskId/screenshot", async (c) => {
  const id = c.get("claims").sub;
  const row = await withUser(id, (db) =>
    db.query("select screenshot from apply_tasks where id = $1 and user_id = $2", [c.req.param("taskId"), id]),
  );
  const image = row.rows[0]?.screenshot as Buffer | undefined;
  if (!image) return c.json({ error: "No screenshot for that task" }, 404);
  return new Response(new Uint8Array(image), {
    headers: { "content-type": "image/png", "cache-control": "private, max-age=60" },
  });
});

app.get("/api/jobs/skipped", async (c) => {
  const id = c.get("claims").sub;
  const rows = await withUser(id, (db) =>
    db.query(
      `select id, source, source_url, title, company, location, work_mode, posted_at, deadline,
              monthly_salary, status, reject_reasons, score, score_reasons
       from jobs where user_id = $1 and status = 'rejected'
       order by found_at desc limit 100`,
      [id],
    ),
  );
  return c.json({ jobs: rows.rows });
});

app.get("/api/jobs/dismissed", async (c) => {
  const id = c.get("claims").sub;
  const rows = await withUser(id, (db) =>
    db.query(
      `select j.id, j.source, j.source_url, j.title, j.company, j.location, j.work_mode, j.posted_at, j.deadline,
              j.monthly_salary, j.status, j.reject_reasons, j.score, j.score_reasons,
              j.apply_method, j.apply_email, j.apply_url, j.found_at,
              f.verdict as feedback_verdict, f.reasons as feedback_reasons, f.note as feedback_note
       from jobs j join feedback f on f.job_id = j.id and f.user_id = j.user_id
       where j.user_id = $1 and f.verdict = 'no'
       order by f.created_at desc limit 100`,
      [id],
    ),
  );
  return c.json({ jobs: rows.rows });
});

app.delete("/api/feedback/:jobId", async (c) => {
  const id = c.get("claims").sub;
  await withUser(id, (db) => db.query("delete from feedback where job_id = $1 and user_id = $2", [c.req.param("jobId"), id]));
  return c.json({ ok: true });
});

app.post("/api/jobs/:jobId/override", async (c) => {
  const id = c.get("claims").sub;
  const row = await withUser(id, async (db) => {
    const updated = await db.query(
      `update jobs set status = 'review', reject_reasons = '{}', updated_at = now()
       where id = $1 and user_id = $2 and status = 'rejected'
       returning id, title, company, location, work_mode, posted_at, source_url, status`,
      [c.req.param("jobId"), id],
    );
    return updated.rows[0] ?? null;
  });
  if (!row) return c.json({ error: "That job was not found in the skipped list." }, 404);
  return c.json({ job: row });
});

app.post("/api/applications/:applicationId/reapply", async (c) => {
  const id = c.get("claims").sub;
  const row = await withUser(id, async (db) => {
    const updated = await db.query(
      `update applications set status = 'draft', sent_at = null, sent_to = null, approved_at = null,
         send_key = null, error = null, updated_at = now()
       where id = $1 and user_id = $2 and status in ('sent', 'replied', 'interview', 'offer', 'rejected')
       returning id, status, updated_at`,
      [c.req.param("applicationId"), id],
    );
    return updated.rows[0] ?? null;
  });
  if (!row) return c.json({ error: "That application cannot be reapplied right now." }, 400);
  return c.json({ application: row });
});

app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "Something went wrong" }, 500);
});

export default app;
