-- Job Scout initial schema for Neon (Lakebase Postgres).
-- Auth users live in neon_auth."user". Every table is scoped by user_id.
-- The API sets app.user_id per request. RLS is forced so even the table owner obeys it.

create table preferences (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,  -- matches Preferences in src/types.ts
  updated_at timestamptz not null default now()
);

create table cv_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  bucket text not null default 'cvs',
  object_key text not null,
  file_name text not null,
  content_type text not null default 'application/pdf',
  size_bytes bigint not null default 0,
  sha256 text,
  is_current boolean not null default false,
  uploaded_at timestamptz not null default now(),
  unique (user_id, object_key),
  unique (id, user_id)
);

create unique index one_current_cv on cv_files (user_id) where is_current;

create table jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  source text not null,
  source_url text not null,
  title text not null,
  company text not null,
  location text,
  work_mode text check (work_mode in ('On-site','Hybrid','Remote')),  -- null means unknown, review only
  description text not null,
  monthly_salary integer,
  posted_at date,             -- null means "ask me", never auto-apply
  deadline date,
  apply_method text not null default 'unknown' check (apply_method in ('email','form','unknown')),
  apply_email text,
  apply_url text,
  fingerprint text not null,  -- normalised title + company + apply target, blocks reposts
  score smallint check (score between 0 and 100),
  score_reasons text,
  status text not null default 'new' check (status in ('new','shortlisted','review','rejected')),
  reject_reasons text[] not null default '{}',
  raw jsonb,
  found_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, fingerprint),
  unique (id, user_id)
);

create table applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  job_id uuid not null,
  cv jsonb,
  cv_file_id uuid,
  cover_letter text,
  email_to text,
  email_subject text,
  email_body text,
  status text not null default 'draft'
    check (status in ('draft','approved','sent','replied','interview','offer','rejected','skipped')),
  send_key text,              -- idempotency key, blocks crash retries from sending twice
  approved_at timestamptz,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id),
  unique (send_key),
  foreign key (job_id, user_id) references jobs (id, user_id) on delete cascade,
  foreign key (cv_file_id, user_id) references cv_files (id, user_id) on delete set null
);

create table feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  job_id uuid not null,
  verdict text not null check (verdict in ('good','no')),
  reasons text[] not null default '{}',
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, job_id),
  foreign key (job_id, user_id) references jobs (id, user_id) on delete cascade
);

create table questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  job_id uuid,
  question text not null,
  context text,
  answer_key text,
  status text not null default 'open' check (status in ('open','answered','skipped')),
  answer text,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  foreign key (job_id, user_id) references jobs (id, user_id) on delete cascade
);

create table saved_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  answer_key text not null,   -- normalised question, used to reuse the answer
  question text not null,
  answer text not null,
  updated_at timestamptz not null default now(),
  unique (user_id, answer_key)
);

create table settings (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  paused boolean not null default false,        -- "Pause everything" switch
  test_mode boolean not null default true,      -- all email goes to test_email until off
  test_email text,
  auto_send_enabled boolean not null default false,
  approvals_count integer not null default 0,   -- first 20 need one tap approval
  telegram_chat_id text,
  daily_send_date date,
  daily_send_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create table run_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  run_id text not null,
  kind text not null,         -- collect, score, send, webhook
  level text not null default 'info' check (level in ('info','warn','error')),
  message text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);

create index jobs_by_status on jobs (user_id, status, posted_at desc);
create index jobs_by_source on jobs (user_id, source, found_at desc);
create index applications_by_status on applications (user_id, status, created_at desc);
create index questions_open on questions (user_id, status, created_at);
create index run_logs_by_time on run_logs (user_id, created_at desc);
create index feedback_by_job on feedback (user_id, job_id);

-- The API sets this per request inside a transaction: set local app.user_id = '<uuid>'.
create or replace function app_current_user() returns uuid
language sql stable
as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

alter table preferences enable row level security;
alter table cv_files enable row level security;
alter table jobs enable row level security;
alter table applications enable row level security;
alter table feedback enable row level security;
alter table questions enable row level security;
alter table saved_answers enable row level security;
alter table settings enable row level security;
alter table run_logs enable row level security;

alter table preferences force row level security;
alter table cv_files force row level security;
alter table jobs force row level security;
alter table applications force row level security;
alter table feedback force row level security;
alter table questions force row level security;
alter table saved_answers force row level security;
alter table settings force row level security;
alter table run_logs force row level security;

create policy own_rows on preferences for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on cv_files for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on jobs for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on applications for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on feedback for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on questions for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on saved_answers for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on settings for all using (user_id = app_current_user()) with check (user_id = app_current_user());
create policy own_rows on run_logs for all using (user_id = app_current_user()) with check (user_id = app_current_user());
