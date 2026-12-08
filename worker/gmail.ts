// Read-only Gmail access for the Jobberman alert source.
import { google, type gmail_v1 } from "googleapis";

export function gmailConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);
}

export function gmailClient(): gmail_v1.Gmail {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Gmail is not connected yet. Run npm run gmail-auth after adding your Google client details.");
  }
  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return google.gmail({ version: "v1", auth });
}

/** All message ids matching a Gmail search, newest first. */
export async function searchMessages(gmail: gmail_v1.Gmail, query: string, max = 50): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  while (ids.length < max) {
    const res = await gmail.users.messages.list({ userId: "me", q: query, maxResults: Math.min(100, max - ids.length), pageToken });
    for (const message of res.data.messages ?? []) if (message.id) ids.push(message.id);
    pageToken = res.data.nextPageToken ?? undefined;
    if (!pageToken) break;
  }
  return ids;
}

export async function getMessage(gmail: gmail_v1.Gmail, id: string): Promise<gmail_v1.Schema$Message> {
  const res = await gmail.users.messages.get({ userId: "me", id, format: "full" });
  return res.data;
}

function decode(data: string | null | undefined): string {
  if (!data) return "";
  return Buffer.from(data, "base64url").toString("utf8");
}

function walk(part: gmail_v1.Schema$MessagePart | undefined, out: { html: string; text: string }) {
  if (!part) return;
  const mime = part.mimeType ?? "";
  if (mime === "text/html" && part.body?.data) out.html += decode(part.body.data);
  else if (mime === "text/plain" && part.body?.data) out.text += decode(part.body.data);
  for (const child of part.parts ?? []) walk(child, out);
}

/** The message bodies, following nested parts. */
export function messageBodies(message: gmail_v1.Schema$Message): { html: string; text: string } {
  const out = { html: "", text: "" };
  walk(message.payload ?? undefined, out);
  if (!out.html && !out.text && message.payload?.body?.data) {
    out.text = decode(message.payload.body.data);
  }
  return out;
}
