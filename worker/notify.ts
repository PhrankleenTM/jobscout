// Sends a run summary to the user's linked Telegram chat. It never throws,
// because a notification must not fail a scan or a send.
import type { PoolClient } from "pg";
import { sendTelegram, sendTelegramTo, telegramConfigured } from "../functions/api/lib/telegram";

export async function notifyUser(
  userId: string,
  withUser: <T>(fn: (db: PoolClient) => Promise<T>) => Promise<T>,
  text: string,
): Promise<void> {
  let chatId: string | null = null;
  try {
    chatId = await withUser(async (db) => {
      const row = await db.query(
        "select external_id from integrations where user_id = $1 and provider = 'telegram' and status = 'connected' limit 1",
        [userId],
      );
      return (row.rows[0]?.external_id as string | undefined) ?? null;
    });
  } catch {
    // Fall through to the personal bot.
  }
  if (chatId) {
    await sendTelegramTo(chatId, text).catch((error) => console.warn("telegram summary failed", error));
    return;
  }
  // The original single-user bot still reads its chat from the environment.
  if (telegramConfigured() && userId === process.env.SCOUT_USER_ID) {
    await sendTelegram(text).catch((error) => console.warn("telegram summary failed", error));
  }
}
