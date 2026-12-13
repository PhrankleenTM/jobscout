-- SaaS foundation: profiles, plans, subscriptions, integrations, usage,
-- notifications, audit, worker history and a cross-user job queue.
-- Every user-owned table stays scoped by user_id and forced RLS.

-- Global plan catalogue ---------------------------------------------------
create table plans (
  id text primary key,
  name text not null,
  price_naira integer not null default 0,
  limits jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into plans (id, name, price_naira, limits) values
  ('free', 'Free', 0, '{"scansPerDay":1,"applicationsPerMonth":3,"aiCallsPerHour":20,"browserMinutesPerDay":10,"emailsPerDay":3,"autoSubmit":false}'::jsonb),
  ('beta', 'Beta', 0, '{"scansPerDay":2,"applicationsPerMonth":30,"aiCallsPerHour":120,"browserMinutesPerDay":60,"emailsPerDay":30,"autoSubmit":false}'::jsonb),
  ('pro', 'Pro', 7500, '{"scansPerDay":2,"applicationsPerMonth":30,"aiCallsPerHour":120,"browserMinutesPerDay":60,"emailsPerDay":30,"autoSubmit":false}'::jsonb)
on conflict (id) do nothing;

-- Global source catalogue -------------------------------------------------
create table source_catalog (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('api', 'rss', 'scrape', 'manual')),
  enabled boolean not null default false,
  countries text[] not null default '{}',
  terms_reviewed_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now()
);

insert into source_catalog (id, name, kind, enabled, countries, notes) values
  ('myjobmag', 'MyJobMag', 'scrape', true, '{NG}', 'Review terms before paid launch.'),
  ('hotnigerianjobs', 'HotNigerianJobs', 'scrape', true, '{NG}', 'Review terms before paid launch.'),
  ('remotive', 'Remotive', 'api', true, '{}', 'Public remote jobs feed.'),
  ('indeed', 'Indeed', 'scrape', false, '{NG}', 'Disabled for SaaS until terms are reviewed.'),
  ('jobberman', 'Jobberman', 'scrape', false, '{NG}', 'Disabled for SaaS until terms are reviewed.'),
  ('telegram', 'Telegram channels', 'scrape', false, '{}', 'Disabled for SaaS until terms are reviewed.')
on conflict (id) do nothing;

-- Profile and onboarding --------------------------------------------------
create table profiles (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  country text not null default 'NG',
  timezone text not null default 'Africa/Lagos',
  onboarding_state text not null default 'started'
    check (onboarding_state in ('started', 'profile', 'cv', 'preferences', 'integrations', 'plan', 'ready')),
  marketing_consent boolean not null default false,
  terms_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Billing ----------------------------------------------------------------
create table subscriptions (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  plan_id text not null default 'free' references plans(id),
  provider text not null default 'manual' check (provider in ('manual', 'paystack', 'stripe')),
  provider_ref text,
  status text not null default 'active'
    check (status in ('trialing', 'active', 'past_due', 'canceled', 'paused')),
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Per-user integrations ---------------------------------------------------
create table integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  provider text not null check (provider in ('telegram', 'email', 'gmail', 'smtp')),
  status text not null default 'connected' check (status in ('connected', 'error', 'revoked')),
  external_id text,
  sealed_secret jsonb,
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index integrations_by_user on integrations (user_id);

-- Usage metering ----------------------------------------------------------
create table usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  kind text not null check (kind in ('scan', 'ai_score', 'ai_tailor', 'browser_apply', 'email_send')),
  quantity numeric(12, 3) not null default 1,
  unit text not null default 'call',
  cost_micros bigint not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index usage_events_by_user on usage_events (user_id, kind, created_at desc);

-- Notifications -----------------------------------------------------------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'telegram')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  read_at timestamptz,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

create index notifications_by_user on notifications (user_id, created_at desc);

-- Admin and audit ---------------------------------------------------------
create table admins (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin', 'support')),
  created_at timestamptz not null default now()
);

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from admins where user_id = app_current_user()) $$;

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references neon_auth."user"(id) on delete set null,
  user_id uuid references neon_auth."user"(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);

create index audit_log_by_user on audit_log (user_id, created_at desc);

-- Worker history ----------------------------------------------------------
create table worker_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  job_id uuid,
  kind text not null check (kind in ('scan', 'prepare', 'apply', 'send', 'notify', 'cleanup')),
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  summary jsonb not null default '{}'::jsonb,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index worker_runs_by_user on worker_runs (user_id, started_at desc);

-- Per-user source access --------------------------------------------------
create table user_sources (
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  source_id text not null references source_catalog(id) on delete cascade,
  enabled boolean not null default true,
  added_at timestamptz not null default now(),
  primary key (user_id, source_id)
);

-- Extend existing tables --------------------------------------------------
alter table preferences add column if not exists schema_version integer not null default 1;

alter table settings add column if not exists timezone text not null default 'Africa/Lagos';
alter table settings add column if not exists beta_cohort text;
alter table settings add column if not exists daily_scan_limit integer not null default 2;
alter table settings add column if not exists onboarding_state text not null default 'started';

alter table applications add column if not exists provider_message_id text;
alter table applications add column if not exists reply_detected_at timestamptz;
alter table applications add column if not exists submitted_via text;

-- Backfill the existing user -------------------------------------------------
insert into profiles (user_id, full_name, onboarding_state)
select u.id, coalesce(p.data->>'fullName', ''), 'ready'
from neon_auth."user" u
left join preferences p on p.user_id = u.id
on conflict (user_id) do nothing;

insert into subscriptions (user_id, plan_id, provider, status)
select u.id, 'beta', 'manual', 'active'
from neon_auth."user" u
on conflict (user_id) do nothing;

insert into user_sources (user_id, source_id, enabled)
select u.id, s.id, true
from neon_auth."user" u
cross join source_catalog s
where s.id in ('myjobmag', 'hotnigerianjobs', 'remotive')
on conflict do nothing;

-- RLS for user-owned tables -------------------------------------------------
alter table profiles enable row level security;
alter table subscriptions enable row level security;
alter table integrations enable row level security;
alter table usage_events enable row level security;
alter table notifications enable row level security;
alter table worker_runs enable row level security;
alter table user_sources enable row level security;
alter table audit_log enable row level security;

alter table profiles force row level security;
alter table subscriptions force row level security;
alter table integrations force row level security;
alter table usage_events force row level security;
alter table notifications force row level security;
alter table worker_runs force row level security;
alter table user_sources force row level security;
alter table audit_log force row level security;

create policy own_rows on profiles for all
  using (user_id = app_current_user() or is_admin())
  with check (user_id = app_current_user());
create policy own_rows on subscriptions for all
  using (user_id = app_current_user() or is_admin())
  with check (user_id = app_current_user());
create policy own_rows on integrations for all
  using (user_id = app_current_user())
  with check (user_id = app_current_user());
create policy own_rows on usage_events for all
  using (user_id = app_current_user() or is_admin())
  with check (user_id = app_current_user());
create policy own_rows on notifications for all
  using (user_id = app_current_user() or is_admin())
  with check (user_id = app_current_user());
create policy own_rows on worker_runs for all
  using (user_id = app_current_user() or is_admin())
  with check (user_id = app_current_user());
create policy own_rows on user_sources for all
  using (user_id = app_current_user())
  with check (user_id = app_current_user());
create policy own_rows on audit_log for select
  using (user_id = app_current_user() or is_admin());
create policy insert_own on audit_log for insert
  with check (actor_id = app_current_user() and (user_id = app_current_user() or is_admin()));

-- Worker role and queue schema ---------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_worker') then
    create role app_worker nologin;
  end if;
end
$$;

create schema if not exists queue;

create table queue.worker_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null check (kind in ('scan', 'prepare', 'apply', 'send', 'notify', 'cleanup')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'dead')),
  priority integer not null default 0,
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  locked_by text,
  locked_until timestamptz,
  idempotency_key text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index worker_jobs_idempotency
  on queue.worker_jobs (user_id, kind, idempotency_key)
  where idempotency_key is not null;

create index worker_jobs_ready on queue.worker_jobs (status, run_at, priority desc);
create index worker_jobs_user on queue.worker_jobs (user_id, kind, status);

alter default privileges in schema public
  grant select, insert, update, delete on tables to app_worker;
alter default privileges in schema public
  grant usage, select on sequences to app_worker;
alter default privileges in schema queue
  grant select, insert, update, delete on tables to app_worker;

grant usage on schema queue to app_worker;
grant select, insert, update, delete on queue.worker_jobs to app_worker;
grant execute on function app_current_user() to app_worker;
grant execute on function is_admin() to app_api;
grant select on plans to app_api, app_worker;
grant select on source_catalog to app_api, app_worker;
grant select on admins to app_api;
grant select, insert, update, delete on profiles, subscriptions, integrations, usage_events, notifications, worker_runs, user_sources, audit_log to app_api, app_worker;
grant select, insert, update, delete on preferences, cv_files, jobs, applications, feedback, questions, saved_answers, settings, run_logs, telegram_channels, apply_tasks to app_worker;
grant usage on schema public to app_worker;
grant usage, select on all sequences in schema public to app_worker;
