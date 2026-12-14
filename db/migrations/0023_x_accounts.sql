-- X accounts whose posts the scout reads. One row per account for one user.
create table if not exists x_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  username text not null,              -- the part after x.com/
  enabled boolean not null default true,
  added_at timestamptz not null default now(),
  unique (user_id, username)
);

create index if not exists x_accounts_by_user on x_accounts (user_id, enabled);

alter table x_accounts enable row level security;
alter table x_accounts force row level security;

drop policy if exists own_rows on x_accounts;
create policy own_rows on x_accounts
  for all using (user_id = app_current_user()) with check (user_id = app_current_user());

grant select, insert, update, delete on x_accounts to app_api, app_worker;

insert into source_catalog (id, name, kind, enabled, countries, notes)
values ('x', 'X accounts', 'api', true, '{}', 'Read through the official X API.')
on conflict (id) do nothing;
