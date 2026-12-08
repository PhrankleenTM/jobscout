# Decisions

Dated notes on choices that change the build brief. The brief in `PROMPT.md` is kept current; this file records why.

## 2026-12-08: Neon replaces Supabase

The build brief named Supabase for data, login, file storage and the Telegram webhook. All of that moves to Neon on the same account.

| Need | Tool |
|---|---|
| Database | Lakebase Postgres on Neon, project `job-scout`, region `aws-us-east-2` |
| Login | Neon Auth (managed Better Auth), public sign-up off, one allowlisted email |
| CV PDF storage | Neon Object Storage, private bucket, one object per user |
| Telegram webhook and API | Neon Functions, session token verified in the handler |
| Frontend | React, TypeScript, Vite on Vercel (unchanged) |
| Scheduled worker | GitHub Actions with Playwright (unchanged) |
| AI | Gemini behind a provider interface (unchanged) |
| Email | Gmail API (unchanged) |

Consequences:

- The browser never holds a database URL. It signs in with Neon Auth and calls a small API on Neon Functions. Every handler verifies the session and filters by `user_id`.
- Row level security stays on as a second line of defence. It cannot rely on `auth.uid()`. Policies use a per-request setting such as `current_setting('app.user_id', true)` set by the API before each query.
- The schema lives in `db/migrations` instead of `supabase/schema.sql`.
- Supabase specific tooling and packages are not used.
- Region `aws-us-east-2` was chosen because it supports Auth, Object Storage and Functions. The existing Neon account already works there.

## Open decisions

- Telegram bot token, Gmail OAuth client, Gemini key and Vercel project are created in later phases, one step at a time.
- Whether to use the Neon AI Gateway in front of Gemini is decided in phase 3, after the free tier warning.
