// Telegram approval messages. The token stays on the server.
export interface TelegramButton {
  text: string;
  data: string;
}

function endpoint(method: string): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("Telegram is not connected.");
  return `https://api.telegram.org/bot${token}/${method}`;
}

export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

async function call(method: string, body: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(endpoint(method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!res.ok || !data.ok) throw new Error(`Telegram ${method} failed: ${data.description ?? res.status}`);
  return data;
}

export async function sendTelegram(text: string, buttons: TelegramButton[][] = []): Promise<void> {
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!chatId) throw new Error("Telegram chat id is not set.");
  await sendTelegramTo(chatId, text, buttons);
}

/** Sends to one user's linked chat, not the environment's chat. */
export async function sendTelegramTo(chatId: string, text: string, buttons: TelegramButton[][] = []): Promise<void> {
  await call("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(buttons.length
      ? { reply_markup: { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } }
      : {}),
  });
}

/** Sends a photo, such as a filled form screenshot, with an optional approval keyboard. */
export async function sendTelegramPhotoTo(
  chatId: string,
  photo: Buffer,
  caption: string,
  buttons: TelegramButton[][] = [],
): Promise<void> {
  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("caption", caption.slice(0, 1000));
  form.append("photo", new Blob([new Uint8Array(photo)], { type: "image/png" }), "form.png");
  if (buttons.length) {
    form.append(
      "reply_markup",
      JSON.stringify({
        inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))),
      }),
    );
  }
  const res = await fetch(endpoint("sendPhoto"), { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!res.ok || !data.ok) throw new Error(`Telegram sendPhoto failed: ${data.description ?? res.status}`);
}

export async function answerCallback(id: string, text: string): Promise<void> {
  await call("answerCallbackQuery", { callback_query_id: id, text });
}

export async function editTelegram(chatId: string, messageId: number, text: string): Promise<void> {
  await call("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    reply_markup: { inline_keyboard: [] },
  });
}
