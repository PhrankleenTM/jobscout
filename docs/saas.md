# SaaS plan and current build

## Product

Job Scout is a personal job application agent. The SaaS turn keeps the same core: find jobs, tailor a CV and cover letter, fill simple application forms, and track what happened. The applicant stays in control: no CAPTCHA or login bypass, no invented facts, and no submission without approval.

First customer: Nigerian job seekers. Sending: platform email with the user's address as reply-to. Billing: Paystack. Teams are out of scope.

## Architecture

```
Web (React on Vercel) -> API (Hono on Neon Functions) -> Neon Postgres (forced RLS)
                                                        |
Scheduler (advisory lock) -> queue.worker_jobs -> Worker (Node + Playwright)
                                                        |
                                        AI, email provider, Telegram
```

- Every user-owned table is scoped by `user_id` with forced row level security.
- The API sets `app.user_id` per transaction.
- The queue lives in schema `queue` with no RLS, readable only by the `app_worker` role.
- The worker claims one job at a time with `FOR UPDATE SKIP LOCKED`, keeps a heartbeat, and retries with backoff.
- Only one worker replica schedules, using a Postgres advisory lock.

## Shared code

`shared/` holds the domain that the web, API and worker must agree on: types, rules, apply-link classification, saved-answer matching, preferences validation, plans and the queue contract.

## Build slices

0. Foundations: shared package, migration 0007 and 0008, queue, secrets, plans, worker daemon, staging branch.
1. Discover and review: per-user scan handler, source registry.
2. Tailor and approve: prepare handler, review UI.
3. Apply and send: apply and send handlers, platform email, notifications.
4. Account and billing: onboarding, settings, Paystack, entitlements.
5. Admin, legal, hardening.
6. Launch rehearsal.

## Local commands

```
npm run dev          web
npm test             unit tests
npm run test:form    browser tests (needs Chrome)
npm run worker       queue worker
npm run scout        single-user scan CLI
npm run migrate      apply migrations (MIGRATE_DATABASE_URL)
```

Integration test against a branch database:

```
$env:TEST_DB_URL = (neon connection-string saas-mvp --role-name job_scout_owner)
npx tsx --test test/queue.integration.test.ts
```

## Environments

| Environment | Database | Web | Worker |
|---|---|---|---|
| Local | `.env.local` | Vite | `npm run worker` |
| Staging | Neon branch `saas-mvp` | Vercel preview | Fly.io `jobscout-worker-staging` |
| Production | Neon `main` | Vercel main | production worker |

Production stays on the previous build until the launch gates pass.

## Staging worker

`fly.toml` and `Dockerfile.worker` are ready. The worker has not been deployed yet because this machine has no Fly CLI or Docker.

Once Fly is installed and you are signed in:

```
fly launch --no-deploy --name jobscout-worker-staging
fly secrets set SCOUT_DATABASE_URL=... APP_ENCRYPTION_KEY=... GEMINI_API_KEY=... TELEGRAM_BOT_TOKEN=... EMAIL_FROM=... EMAIL_PROVIDER_API_KEY=... PAYSTACK_SECRET_KEY=...
fly deploy
fly logs
```

Use the `app_worker` connection string for `SCOUT_DATABASE_URL`. Keep one worker replica until the scheduler lock and queue are proven.

## Admin console

Set an admin by running this once as the database owner:

```
insert into admins (user_id) values ('<your auth user id>') on conflict do nothing;
```

The Admin tab appears only for admins. It shows queue depth, users, recent jobs and the audit log.

