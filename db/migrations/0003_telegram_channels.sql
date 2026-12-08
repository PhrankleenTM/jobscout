-- Public Telegram job channels the scout reads. Each row is one channel for one user.
create table telegram_channels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  username text not null,              -- the part after t.me/
  title text,
  enabled boolean not null default true,
  added_at timestamptz not null default now(),
  last_checked_at timestamptz,
  unique (user_id, username)
);

create index telegram_channels_by_user on telegram_channels (user_id, enabled);

alter table telegram_channels enable row level security;
alter table telegram_channels force row level security;

create policy own_rows on telegram_channels
  for all using (user_id = app_current_user()) with check (user_id = app_current_user());

grant select, insert, update, delete on telegram_channels to app_api;
