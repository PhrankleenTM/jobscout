# Launch checklist

Status as of 13 December 2026. Tick a box only when it is verified, not when it is merely planned.

## Built and verified

- [x] Shared domain package (`shared/`) for types, rules, answers, preferences, plans, queue.
- [x] SaaS database schema, migrations 0007 to 0016, applied on the `saas-mvp` branch.
- [x] Queue with claim, retry, dead letter, reaper and per-user locks.
- [x] Worker daemon and handlers for scan, apply and send.
- [x] Per-user entitlements and usage records.
- [x] API: onboarding, sources, integrations, billing, admin, account export and delete.
- [x] Platform email sender with reply-to.
- [x] Per-user Telegram linking.
- [x] Admin console and audit log.
- [x] Onboarding wizard, billing card, legal pages.
- [x] Auth: email and password sign-up enabled on the project.
- [x] Local preview sign-up works after syncing auth users into the branch copy.
- [x] Unit tests, browser tests and production build pass.

## Needs credentials or a host

- [ ] Commit the SaaS branch, then push to `main`.
- [x] Apply migrations to production (done 13 December 2026, 0007 to 0016).

  ```powershell
  $env:MIGRATE_DATABASE_URL = (neon connection-string main --role-name job_scout_owner)
  npx tsx scripts/migrate.ts --baseline-through 0006_task_screenshot.sql
  ```

- [x] Deploy the API (done 13 December 2026, `/health` is ok and `/api/sources` exists).

  ```powershell
  neon deploy --env .env.production -y
  ```

- [ ] Deploy the worker to Fly.io (needs Fly CLI and Docker).

  Once the app exists, add a `FLY_API_TOKEN` repository secret and
  `.github/workflows/deploy-worker.yml` deploys on every push to `main` that
  touches worker code. To deploy by hand:

  ```powershell
  fly launch --no-deploy --name jobscout-worker-staging
  fly secrets import < .env.staging
  fly deploy
  fly logs
  ```

- [ ] Add `PAYSTACK_SECRET_KEY`. The Pro plan is created on Paystack at the first checkout, so `PAYSTACK_PLAN_PRO` is only an override.
- [ ] Point the Paystack webhook at `https://<api-host>/api/billing/webhook` (renewals, cancellations and failed payments depend on it).
- [ ] Run migration `0024_paystack_subscriptions.sql` (`npx tsx scripts/migrate.ts`).
- [ ] Set up the sending domain with SPF, DKIM and DMARC.
- [ ] Create the Telegram bot, set its username and webhook secret, and register the webhook.
- [ ] Run the two-user rehearsal: sign up, onboard, scan, review, fill, approve, send, reply, upgrade, cancel, export, delete.
- [ ] Open signups or invite the first beta users.

## Environment variables

API (Neon Function):

```
APP_DATABASE_URL, NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL, APP_ORIGINS, APP_PUBLIC_URL,
GEMINI_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET,
EMAIL_FROM, EMAIL_PROVIDER, EMAIL_PROVIDER_API_KEY,
GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET,
PAYSTACK_SECRET_KEY, PAYSTACK_PLAN_PRO, APP_ENCRYPTION_KEY
```

Worker:

```
SCOUT_DATABASE_URL (app_worker role), GEMINI_API_KEY, X_BEARER_TOKEN,
TELEGRAM_BOT_TOKEN, EMAIL_FROM, EMAIL_PROVIDER, EMAIL_PROVIDER_API_KEY,
GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, APP_ENCRYPTION_KEY
```

Web (Vercel):

```
VITE_API_URL, VITE_NEON_AUTH_URL
```

## Notes

- Keep one worker replica until the scheduler lock and queue are proven.
- Neon Auth is project-level, so new signups land in the main auth database. Before testing a new account on a branch, copy users over with `scripts/sync-auth-users.ts` (SOURCE_DB_URL and TARGET_DB_URL as the branch owners).
- Production keeps the current app until every box above the rehearsal is ticked.
- Never commit `.env.local`, `.env.staging` or `.neon`.
