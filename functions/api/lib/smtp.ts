// Sends through a user's own mail server. Credentials are decrypted from the
// integrations table at send time, never kept in the browser.
import nodemailer from "nodemailer";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
}

export interface SmtpMessage {
  to: string;
  replyTo?: string;
  subject: string;
  body: string;
  attachment?: { fileName: string; content: Buffer };
}

function transport(config: SmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.username ? { user: config.username, pass: config.password } : undefined,
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 30_000,
  });
}

/** Opens the server and checks the login without sending anything. */
export async function verifySmtp(config: SmtpConfig): Promise<void> {
  await transport(config).verify();
}

export async function sendSmtp(config: SmtpConfig, message: SmtpMessage): Promise<{ id: string }> {
  const info = await transport(config).sendMail({
    from: config.fromName ? `"${config.fromName}" <${config.fromEmail}>` : config.fromEmail,
    to: message.to,
    replyTo: message.replyTo,
    subject: message.subject,
    text: message.body,
    attachments: message.attachment
      ? [{ filename: message.attachment.fileName, content: message.attachment.content }]
      : undefined,
  });
  return { id: info.messageId };
}
