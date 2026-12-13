// Sends application email from the platform domain, with the applicant's
// address as reply-to. Falls back to the Gmail sender for local use.
import { sendMail, type MailInput } from "./mail";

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
