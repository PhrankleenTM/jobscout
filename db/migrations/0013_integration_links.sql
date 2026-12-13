-- One-time links for connecting a chat or address to an account.
create table integration_links (
  token text primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  provider text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table integration_links enable row level security;
alter table integration_links force row level security;
create policy own_rows on integration_links for all
  using (user_id = app_current_user()) with check (user_id = app_current_user());
grant select, insert, update, delete on integration_links to app_api;

-- The Telegram webhook has no user session, so it consumes the token here.
create or replace function consume_integration_link(p_token text, p_external_id text, p_metadata jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid;
begin
  select user_id into uid
  from integration_links
  where token = p_token and provider = 'telegram' and used_at is null and expires_at > now()
  for update;
  if uid is null then
    return null;
  end if;

  update integration_links set used_at = now() where token = p_token;

  insert into integrations (user_id, provider, status, external_id, metadata)
  values (uid, 'telegram', 'connected', p_external_id, p_metadata)
  on conflict (user_id, provider) do update
    set status = 'connected',
        external_id = excluded.external_id,
        metadata = integrations.metadata || excluded.metadata,
        updated_at = now();
  return uid;
end;
$$;

grant execute on function consume_integration_link(text, text, jsonb) to app_api;

-- The webhook only has a chat id, so this maps it back to its account.
create or replace function user_for_integration(p_provider text, p_external_id text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select user_id from integrations
  where provider = p_provider and external_id = p_external_id and status = 'connected'
  limit 1
$$;

grant execute on function user_for_integration(text, text) to app_api;
