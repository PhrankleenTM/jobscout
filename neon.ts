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
        APP_ORIGINS: {
          value: process.env.APP_ORIGINS ?? "http://localhost:5173,http://localhost:5199",
          required: false,
        },
      },
    },
  },
});
