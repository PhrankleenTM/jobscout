// Sends one application email through the Gmail API, with an optional CV attachment.
export interface MailCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

const cached = new Map<string, { token: string; expires: number }>();

async function accessTokenFor(credentials: MailCredentials): Promise<string> {
  const hit = cached.get(credentials.refreshToken);
  if (hit && hit.expires > Date.now() + 30_000) return hit.token;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Gmail sign-in failed (${body.error ?? res.status}). Reconnect Gmail with send access.`);
  }
  cached.set(credentials.refreshToken, { token: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

async function accessToken(): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) throw new Error("Gmail sending is not connected.");
  return accessTokenFor({ clientId, clientSecret, refreshToken });
}

const encodeHeader = (text: string) =>
  /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;

const wrap = (base64: string) => base64.replace(/(.{76})/g, "$1\r\n");

export interface MailInput {
  from: string;
  to: string;
  subject: string;
  body: string;
  attachment?: { fileName: string; content: Buffer };
}

export function buildRawMessage({ from, to, subject, body, attachment }: MailInput): string {
  const boundary = `jobscout-${Date.now().toString(36)}`;
  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap(Buffer.from(body, "utf8").toString("base64")),
  ];
  if (attachment) {
    lines.push(
      `--${boundary}`,
      `Content-Type: application/pdf; name="${encodeHeader(attachment.fileName)}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${encodeHeader(attachment.fileName)}"`,
      "",
      wrap(attachment.content.toString("base64")),
    );
  }
  lines.push(`--${boundary}--`, "");
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export async function sendMail(input: MailInput, credentials?: MailCredentials): Promise<{ id: string }> {
  const token = credentials ? await accessTokenFor(credentials) : await accessToken();
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ raw: buildRawMessage(input) }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !body.id) {
    throw new Error(`Gmail could not send it (${res.status}): ${body.error?.message?.slice(0, 160) ?? "unknown error"}`);
  }
  return { id: body.id };
}
