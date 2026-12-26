# Job Scout

> Read this file first. It describes the whole project and where work stopped.

## 1. Overview

Job Scout is a job application agent SaaS. A user saves their job preferences, base CV and salary expectations, clicks "Scan now", and a worker finds matching jobs from sources (Telegram channels, X accounts, Nigerian job boards). The user clicks to prepare an application, reviews it, then clicks "Send application". Email applications already work end to end. Form applications go through an n8n worker workflow on an Oracle VM.

## 2. Current Status

- Stage: Building / Testing
- Last updated: Sat Dec 26 2026
- Last completed step: Adjusted truth-check summary note wording and removed repeated CV headline line in PDF; frontend deployed and alias repointed; Neon API deploy blocked (auth expired).
- Currently working on: None, waiting for approval to commit and deploy

## 3. Next Steps

1. Create PROJECT.md entries going forward after every approved change
2. Test the n8n `fill-form` workflow against a real job link
3. Verify the Telegram approval flow end to end

## 4. Tech Stack

| Part | Choice | Notes |
|------|--------|-------|
| Frontend | React 19 + Vite | Vercel preview at `jobscout-eight-nu.vercel.app` |
| API / Worker runtime | Node 22 + Hono | Neon Function on branch `main` |
| Database | Neon Lakebase Postgres | `app_api` / `app_worker` roles |
| Auth | Neon Auth (Managed Better Auth) | |
| Storage | Neon Object Storage | CV PDFs |
| Worker queue | Postgres queue schema | Fly.io (trial, stopped) + n8n VM |
| Browser automation | Playwright + Chromium | Oracle VM Ubuntu 24.04 |
| Orchestration | n8n 1.123.111 | Self-hosted on Oracle VM |
| Scheduling | GitHub Actions cron + Fly worker cron | |
| Payments | Paystack | Staging/test keys ready |

## 5. Folder Structure

```
jobscout-mvp/
  src/                 React frontend
  functions/api/       Neon Function API (Hono)
    lib/               paystack, tailor, ats, telegram, email, secrets, smtp
  worker/              scan, prepare, send, form-fill, apply
  db/migrations/       SQL migrations 0001-0026
  test/                unit tests
  n8n/                 n8n workflow/service definitions
  .github/workflows/   check, scout, worker, deploy-worker
```

## 6. Features

| Feature | Status | Where it lives |
|---------|--------|----------------|
| Job scanning from multiple sources | Done | worker/run.ts |
| Hard filter rules | Done | src/rules.ts |
| Application drafting with truth check | Done | functions/api/lib/tailor.ts |
| ATS keyword score | Done | functions/api/lib/ats.ts |
| Auto-send via Gmail/SMTP | Done | functions/api/lib/email.ts |
| Paystack billing checkout + webhook | Done | functions/api/index.ts |
| Form filling via Playwright | Done | worker/form-fill.ts |
| Form task queue + approve/skip | Done | functions/api/index.ts, worker/handlers |
| Telegram form screenshot + approval buttons | Done | functions/api/lib/telegram.ts |
| Browser extension job clipper | Done | extension/ |
| n8n orchestration | Done | Oracle VM, n8n/fill-form.json |

## 7. Database

Tables: `jobs`, `applications`, `apply_tasks`, `subscriptions`, `plans`, `usage_events`, `feedback`, `preferences`, `integrations`, `telegram_channels`, `x_accounts`, `cv_files`, `billing_events`, `run_logs`, `queue.worker_jobs`.

## 8. API / Routes

| Endpoint | Method | Purpose |
|----------|--------|---------|
| /api/jobs | GET | List open jobs for user |
| /api/applications/prepare | POST | AI draft + truth check + ATS score |
| /api/billing/checkout | POST | Start Paystack payment |
| /api/billing/cancel | POST | Cancel subscription |
| /api/billing/webhook | POST | Paystack webhook (idempotent) |
| /api/billing/verify | POST | Confirm payment on return |
| /api/telegram/webhook | POST | Telegram bot commands and approvals |
| /api/apply-tasks | POST | Create a form-filling task |
| /api/apply-tasks/:taskId | PATCH | Approve / retry / skip a task |
| /api/apply-tasks/:taskId/screenshot | GET | Get the form screenshot |
| /api/interview/questions | POST | Generate interview questions |
| /api/interview/feedback | POST | Score an interview answer |
| /api/tokens | POST/GET/DELETE | Personal API tokens for extension |

## 9. Environment Variables

Names only, no real values:
- `APP_DATABASE_URL`, `SCOUT_DATABASE_URL`
- `GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`
- `APP_ENCRYPTION_KEY`, `APP_ORIGINS`, `APP_PUBLIC_URL`
- `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_PRO`
- `EMAIL_FROM`, `EMAIL_PROVIDER`, `EMAIL_PROVIDER_API_KEY`
- `X_BEARER_TOKEN`, `WORKER_DISPATCH`, `GITHUB_DISPATCH_TOKEN`
- `GEMINI_RPM`, `GEMINI_RPD`, `GEMINI_BUDGET_PERCENT`

## 10. How to Run

Local frontend: `npm run dev` in `jobscout-mvp`
Local tests: `npm test`
Local build: `npm run build`
API deploy: `neon deploy --env .env.production -y --wait`
VM worker: `npm run worker` (needs SCOUT_DATABASE_URL with `options=-c role=app_worker`)
n8n on VM: `systemctl start jobscout-n8n`, then SSH tunnel `ssh -L 5678:localhost:5678 ubuntu@<vm-ip>` and open http://localhost:5678

## 11. Decisions

- n8n orchestrates (schedule + retry + alerts); app handles sending (keeps credentials and plan limits in one place)
- Form filling uses a headless Chromium worker; never submits without user approval
- Worker runs as `app_worker` role via `SET ROLE`, not as `app_api`
- Paystack plan code is created automatically from `PAYSTACK_SECRET_KEY` on first checkout

## 12. Open Questions

- Exact path for PROJECT.md if the owner wants it at `job-scout/` root rather than `jobscout-mvp/`
- Production VM: ARM Flex capacity unavailable; x86 micro is running with 952 MiB RAM + 2 GB swap

## 13. Known Issues

- Fly.io trial stops always-on VM after 5 minutes; worker uses GitHub Actions cron (every 10 min) until Fly billing is added
- Remotive Apply button leads to JobCopilot marketing page; agent stops honestly
- Sites behind login/CAPTCHA stop with NEEDS_YOU status

## 14. Change Log

### Sat Dec 26 2026 — Truth note and CV headline
- What changed: Changed the prepare-job summary note to "Draft has issues." in `src/App.tsx`. Removed the italic headline line from the generated CV PDF in `functions/api/lib/pdf.ts`.
- Files touched: `src/App.tsx`, `functions/api/lib/pdf.ts`, `PROJECT.md`
- Approved by owner: yes (1A, 2A)

### Sat Dec 26 2026 — Push + alias repoint
- What changed: Branch `saas-mvp` pushed to origin; Vercel alias `jobscout-eight-nu.vercel.app` reassigned from the old `jobscout` project deployment to the fixed `jobscout-mvp` production deployment.
- Files touched: none
- Approved by owner: yes

### Sat Dec 26 2026 — Fix blank screen after sign-in
- What changed: Moved the API busy-bar `useEffect` above the early `prefs` return in `src/App.tsx` to fix a hook-order crash (React #310). Added an error boundary in `src/main.tsx` with a sign-out/reload button. Verified `npm run build` and a mocked signed-in dashboard render.
- Files touched: `src/App.tsx`, `src/main.tsx`, `PROJECT.md`
- Approved by owner: yes

### Mon Dec 21 2026 — Form agent wired into app + n8n VM setup
- What changed: `task:approve` / `task:skip` Telegram callbacks; `sendTelegramPhotoTo`; form task API routes; frontend task panel; n8n service on Oracle VM; `fill-form` workflow
- Files touched: `functions/api/lib/telegram.ts`, `worker/process-apply.ts`, `functions/api/index.ts`, `src/App.tsx`, `src/api.ts`, `src/styles.css`, `n8n/`, `db/migrations/0026_api_tokens.sql`
- Approved by owner: yes

### Mon Dec 21 2026 — Paystack billing complete
- What changed: real cancellation calls Paystack; `verify` endpoint; webhook handles all event types; automatic plan creation from secret key; subscription downgrade on expiry
- Files touched: `functions/api/lib/paystack.ts`, `functions/api/index.ts`, `db/migrations/0024_paystack_subscriptions.sql`, `src/App.tsx`, `src/api.ts`, `.env.example`, `test/paystack.test.ts`
- Approved by owner: yes

### Mon Dec 21 2026 — Scanner + contact reading performance
- What changed: contact pages read in parallel (per-host concurrency); configurable concurrency and delay
- Files touched: `worker/run.ts`
- Approved by owner: yes

### Mon Dec 21 2026 — Password curtain button + letter formatting
- What changed: `PasswordInput` component with curtain toggle; `tidyProse` normaliser for cover letters/emails
- Files touched: `src/PasswordInput.tsx`, `src/styles.css`, `src/AuthScreen.tsx`, `functions/api/lib/tailor.ts`, `test/tailor-format.test.ts`
- Approved by owner: yes

### Mon Dec 21 2026 — ATS keyword score
- What changed: `functions/api/lib/ats.ts`; stored with application; shown in job card; unit tests
- Files touched: `functions/api/lib/ats.ts`, `functions/api/index.ts`, `src/App.tsx`, `src/api.ts`, `src/styles.css`, `test/ats.test.ts`
- Approved by owner: yes

### Mon Dec 21 2026 — Application tracker funnel
- What changed: funnel counts + reply rate on Applications tab
- Files touched: `src/App.tsx`, `src/styles.css`
- Approved by owner: yes

### Mon Dec 21 2026 — API tokens + browser extension
- What changed: hashed personal API tokens; job clip endpoint; Chrome MV3 extension in `extension/`
- Files touched: `functions/api/lib/tokens.ts`, `functions/api/index.ts`, `src/App.tsx`, `src/api.ts`, `src/styles.css`, `extension/`, `test/tokens.test.ts`, `db/migrations/0026_api_tokens.sql`
- Approved by owner: yes

### Mon Dec 21 2026 — Interview practice
- What changed: `/api/interview/questions` and `/api/interview/feedback` routes; frontend panel with score, strengths, improvements, example answer
- Files touched: `functions/api/index.ts`, `src/App.tsx`, `src/api.ts`, `src/styles.css`
- Approved by owner: yes
