// Sends application email from the platform domain, with the applicant's
// address as reply-to. A user's own SMTP server takes over when connected.
import type { Pool, PoolClient } from "pg";
import { sendMail, type MailCredentials, type MailInput } from "./mail";
import { encryptionKey, openSecret, type SealedSecret } from "./secrets";
import { sendSmtp, type SmtpConfig } from "./smtp";

export interface OutgoingEmail {
  to: string;
  replyTo?: string;
  subject: string;
  body: string;
  attachment?: { fileName: string; content: Buffer };
}

export function platformEmailConfigured(): boolean {
  return Boolean(process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM);
}

async function sendWithProvider(input: OutgoingEmail): Promise<{ id: string }> {
  const provider = (process.env.EMAIL_PROVIDER ?? "resend").toLowerCase();
  const from = process.env.EMAIL_FROM!;
  const key = process.env.EMAIL_PROVIDER_API_KEY!;

  if (provider === "postmark") {
    const res = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: { "content-type": "application/json", "x-postmark-server-token": key },
      body: JSON.stringify({
        From: from,
        To: input.to,
        ReplyTo: input.replyTo,
        Subject: input.subject,
        TextBody: input.body,
        Attachments: input.attachment
          ? [{ Name: input.attachment.fileName, Content: input.attachment.content.toString("base64"), ContentType: "application/pdf" }]
          : [],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => ({}))) as { MessageID?: string; Message?: string };
    if (!res.ok || !data.MessageID) throw new Error(`Email could not be sent (${res.status}): ${data.Message?.slice(0, 160) ?? "unknown error"}`);
    return { id: data.MessageID };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to: [input.to],
      reply_to: input.replyTo || undefined,
      subject: input.subject,
      text: input.body,
      attachments: input.attachment
        ? [{ filename: input.attachment.fileName, content: input.attachment.content.toString("base64") }]
        : undefined,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: { message?: string } };
  if (!res.ok || !data.id) {
    throw new Error(`Email could not be sent (${res.status}): ${(data.error?.message ?? data.message ?? "unknown error").slice(0, 160)}`);
  }
  return { id: data.id };
}

/** Uses the platform sender when configured, otherwise the Gmail path. */
export async function sendApplicationEmail(input: OutgoingEmail): Promise<{ id: string }> {
  if (platformEmailConfigured()) return sendWithProvider(input);

  const legacy: MailInput = {
    from: input.replyTo || process.env.EMAIL_FROM || "",
    to: input.to,
    subject: input.subject,
    body: input.body,
    attachment: input.attachment,
  };
  return sendMail(legacy);
}

interface SmtpMetadata {
  host?: string;
  port?: number;
  secure?: boolean;
  fromEmail?: string;
  fromName?: string;
}

async function withUser<T>(pool: Pool, userId: string, fn: (db: PoolClient) => Promise<T>): Promise<T> {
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

/** The user's connected SMTP sender, or null when they use the platform one. */
export async function loadSmtp(pool: Pool, userId: string): Promise<SmtpConfig | null> {
  return withUser(pool, userId, async (db) => {
    const row = await db.query(
      "select external_id, sealed_secret, metadata from integrations where user_id = $1 and provider = 'smtp' and status = 'connected' limit 1",
      [userId],
    );
    const found = row.rows[0];
    if (!found?.sealed_secret) return null;
    const meta = (found.metadata ?? {}) as SmtpMetadata;
    const secret = JSON.parse(openSecret(found.sealed_secret as SealedSecret, encryptionKey(process.env.APP_ENCRYPTION_KEY))) as {
      username?: string;
      password?: string;
    };
    return {
      host: meta.host ?? "",
      port: Number(meta.port ?? 587),
      secure: Boolean(meta.secure),
      username: secret.username ?? "",
      password: secret.password ?? "",
      fromEmail: found.external_id ?? meta.fromEmail ?? "",
      fromName: meta.fromName ?? "",
    };
  });
}

/** The user's connected Gmail sender, or null when they have not connected one. */
export async function loadGmail(
  pool: Pool,
  userId: string,
): Promise<{ fromEmail: string; credentials: MailCredentials } | null> {
  return withUser(pool, userId, async (db) => {
    const row = await db.query(
      "select external_id, sealed_secret, metadata from integrations where user_id = $1 and provider = 'gmail' and status = 'connected' limit 1",
      [userId],
    );
    const found = row.rows[0];
    if (!found?.sealed_secret) return null;
    const secret = JSON.parse(openSecret(found.sealed_secret as SealedSecret, encryptionKey(process.env.APP_ENCRYPTION_KEY))) as {
      refreshToken?: string;
    };
    const clientId = process.env.GMAIL_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GMAIL_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;
    if (!secret.refreshToken || !clientId || !clientSecret) return null;
    const meta = (found.metadata ?? {}) as { email?: string };
    return {
      fromEmail: found.external_id ?? meta.email ?? "",
      credentials: { clientId, clientSecret, refreshToken: secret.refreshToken },
    };
  });
}

/** Sends from the user's own address when connected, otherwise the platform. */
export async function sendForUser(pool: Pool, userId: string, input: OutgoingEmail): Promise<{ id: string }> {
  const gmail = await loadGmail(pool, userId);
  if (gmail) {
    return sendMail(
      {
        from: gmail.fromEmail,
        to: input.to,
        subject: input.subject,
        body: input.body,
        attachment: input.attachment,
      },
      gmail.credentials,
    );
  }
  const smtp = await loadSmtp(pool, userId);
  if (!smtp) return sendApplicationEmail(input);
  return sendSmtp(smtp, input);
}
