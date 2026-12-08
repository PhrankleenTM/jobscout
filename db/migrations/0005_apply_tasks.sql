-- Queue of application forms the worker should open and fill. It never submits.
create table apply_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  job_id uuid not null,
  application_id uuid not null references applications(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','running','filled','approved','submitting','submitted','blocked','failed')),
  report jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (job_id, user_id) references jobs (id, user_id) on delete cascade
);

create index apply_tasks_by_status on apply_tasks (status, created_at);
create index apply_tasks_by_user on apply_tasks (user_id, created_at desc);

alter table apply_tasks enable row level security;
alter table apply_tasks force row level security;
create policy own_rows on apply_tasks
  for all using (user_id = app_current_user()) with check (user_id = app_current_user());

grant select, insert, update, delete on apply_tasks to app_api;
