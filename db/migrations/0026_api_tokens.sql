-- Personal API tokens for the browser extension. Only the hash is stored.
create table if not exists api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  name text not null default 'Browser extension',
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists api_tokens_by_user on api_tokens (user_id);

grant select, insert, update, delete on api_tokens to app_api;
