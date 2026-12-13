-- Admin controls for plans, sources and user access. Each function checks
-- is_admin() and writes an audit row, so the API stays thin.
create or replace function public.admin_update_plan(p_plan text, p_price integer, p_limits jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'Not an admin'; end if;
  if p_price is not null and p_price < 0 then raise exception 'Price cannot be negative'; end if;

  update plans
  set price_naira = coalesce(p_price, price_naira),
      limits = case when p_limits is null then limits else limits || p_limits end
  where id = p_plan;
  if not found then return false; end if;

  insert into audit_log (actor_id, action, metadata)
  values (app_current_user(), 'admin.update_plan', jsonb_build_object('plan', p_plan, 'price', p_price, 'limits', p_limits));
  return true;
end;
$$;

create or replace function public.admin_set_source(p_source text, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'Not an admin'; end if;
  update source_catalog set enabled = p_enabled where id = p_source;
  if not found then return false; end if;
  insert into audit_log (actor_id, action, metadata)
  values (app_current_user(), 'admin.set_source', jsonb_build_object('source', p_source, 'enabled', p_enabled));
  return true;
end;
$$;

create or replace function public.admin_set_user_plan(p_user uuid, p_plan text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'Not an admin'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Unknown plan %', p_plan; end if;

  insert into subscriptions (user_id, plan_id, provider, status)
  values (p_user, p_plan, 'manual', 'active')
  on conflict (user_id) do update
  set plan_id = excluded.plan_id, provider = 'manual', status = 'active', updated_at = now();

  insert into audit_log (actor_id, user_id, action, metadata)
  values (app_current_user(), p_user, 'admin.set_user_plan', jsonb_build_object('plan', p_plan));
  return true;
end;
$$;

create or replace function public.admin_set_user_scope(p_user uuid, p_scope text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'Not an admin'; end if;
  if p_scope not in ('full', 'admin_only') then raise exception 'Unknown scope %', p_scope; end if;

  insert into admins (user_id, scope) values (p_user, p_scope)
  on conflict (user_id) do update set scope = excluded.scope;

  insert into audit_log (actor_id, user_id, action, metadata)
  values (app_current_user(), p_user, 'admin.set_user_scope', jsonb_build_object('scope', p_scope));
  return true;
end;
$$;

grant execute on function public.admin_update_plan(text, integer, jsonb) to app_api;
grant execute on function public.admin_set_source(text, boolean) to app_api;
grant execute on function public.admin_set_user_plan(uuid, text) to app_api;
grant execute on function public.admin_set_user_scope(uuid, text) to app_api;

-- The user list also shows the staff scope so the console can edit it.
drop function if exists public.admin_user_list(text, integer);
create or replace function public.admin_user_list(p_query text default '', p_limit integer default 50)
returns table (
  user_id uuid,
  email text,
  full_name text,
  plan_id text,
  paused boolean,
  onboarding_state text,
  created_at timestamptz,
  scope text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not an admin';
  end if;
  return query
    select u.id, u.email::text, coalesce(p.full_name, ''), coalesce(s.plan_id, 'free'),
           coalesce(st.paused, false), coalesce(p.onboarding_state, 'started'), u."createdAt", ad.scope
    from neon_auth."user" u
    left join profiles p on p.user_id = u.id
    left join subscriptions s on s.user_id = u.id
    left join settings st on st.user_id = u.id
    left join admins ad on ad.user_id = u.id
    where p_query = ''
       or u.email::text ilike '%' || p_query || '%'
       or coalesce(p.full_name, '') ilike '%' || p_query || '%'
    order by u."createdAt" desc
    limit greatest(1, least(p_limit, 100));
end;
$$;

grant execute on function public.admin_user_list(text, integer) to app_api;
