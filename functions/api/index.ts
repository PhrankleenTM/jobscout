import { Hono } from "hono";
import { Pool, type PoolClient } from "pg";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { attachDatabasePool } from "@neon/functions";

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

type Claims = { sub: string; email?: string };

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
    return {
      preferences: prefs.rows[0]?.data ?? null,
      settings: settings.rows[0] ?? null,
      cv: cv.rows[0] ?? null,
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

  const paused = typeof body.paused === "boolean" ? body.paused : null;
  const testMode = typeof body.testMode === "boolean" ? body.testMode : null;
  const testEmail = typeof body.testEmail === "string" ? body.testEmail : null;
  const autoSend = typeof body.autoSendEnabled === "boolean" ? body.autoSendEnabled : null;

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
              f.verdict as feedback_verdict, f.reasons as feedback_reasons, f.note as feedback_note
       from jobs j
       left join feedback f on f.job_id = j.id and f.user_id = j.user_id
       where j.user_id = $1 and j.status in ('new', 'review', 'shortlisted')
       order by j.score desc nulls last, j.posted_at desc nulls last, j.found_at desc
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

app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "Something went wrong" }, 500);
});

export default app;
