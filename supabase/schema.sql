-- Job Scout tables. Run once in the Supabase SQL editor.
create table preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,  -- matches Preferences in src/types.ts
  updated_at timestamptz not null default now()
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  source_url text not null,
  title text not null,
  company text not null,
  location text,
  work_mode text check (work_mode in ('On-site','Hybrid','Remote')),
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
  found_at timestamptz not null default now(),
  unique (user_id, fingerprint),
  unique (id, user_id)
);

create table applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  job_id uuid not null,
  cv jsonb,
  cover_letter text,
  email_subject text,
  email_body text,
  status text not null default 'draft'
    check (status in ('draft','approved','sent','replied','interview','offer','rejected','skipped')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, job_id),
  foreign key (job_id, user_id) references jobs (id, user_id) on delete cascade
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

create index jobs_by_status on jobs (user_id, status, posted_at desc);

-- Each signed-in user sees only their own rows.
alter table preferences enable row level security;
alter table jobs enable row level security;
alter table applications enable row level security;
alter table feedback enable row level security;

create policy own_rows on preferences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_rows on jobs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_rows on applications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_rows on feedback for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
