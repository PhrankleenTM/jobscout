// Sends application email from the user's own connected address.
// There is no platform fallback: without Gmail or SMTP nothing is sent.
import type { Pool, PoolClient } from "pg";
import { sendMail, type MailCredentials } from "./mail";
import { encryptionKey, openSecret, type SealedSecret } from "./secrets";
import { sendSmtp, type SmtpConfig } from "./smtp";

export interface OutgoingEmail {
  to: string;
  replyTo?: string;
  subject: string;
  body: string;
  attachment?: { fileName: string; content: Buffer };
}

/** Thrown when the user has not connected a way to send mail yet. */
export class NoEmailSenderError extends Error {
  constructor() {
    super("Connect your email or SMTP in Settings before sending applications.");
    this.name = "NoEmailSenderError";
  }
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

/** Sends from the user's own address. Gmail first, then their SMTP server. */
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
  if (smtp) return sendSmtp(smtp, input);
  throw new NoEmailSenderError();
}
