import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  buckets: {
    cvs: {},
  },
  functions: {
    api: {
      name: "job scout api",
      source: "functions/api/index.ts",
      env: {
        APP_DATABASE_URL: { value: process.env.APP_DATABASE_URL, required: true },
        GEMINI_API_KEY: { value: process.env.GEMINI_API_KEY, required: true },
        GOOGLE_CLIENT_ID: { value: process.env.GOOGLE_CLIENT_ID, required: true },
        GOOGLE_CLIENT_SECRET: { value: process.env.GOOGLE_CLIENT_SECRET, required: true },
        GOOGLE_REFRESH_TOKEN: { value: process.env.GOOGLE_REFRESH_TOKEN, required: true },
        SCOUT_USER_ID: { value: process.env.SCOUT_USER_ID, required: true },
        TELEGRAM_BOT_TOKEN: { value: process.env.TELEGRAM_BOT_TOKEN, required: true },
        TELEGRAM_CHAT_ID: { value: process.env.TELEGRAM_CHAT_ID, required: true },
        TELEGRAM_WEBHOOK_SECRET: { value: process.env.TELEGRAM_WEBHOOK_SECRET, required: true },
        GITHUB_DISPATCH_TOKEN: { value: process.env.GITHUB_DISPATCH_TOKEN, required: true },
        WORKER_DISPATCH: { value: process.env.WORKER_DISPATCH ?? "0", required: false },
        APP_ENCRYPTION_KEY: { value: process.env.APP_ENCRYPTION_KEY, required: true },
        APP_ORIGINS: {
          value: process.env.APP_ORIGINS ?? "http://localhost:5173,http://localhost:5199",
          required: false,
        },
      },
    },
  },
});
