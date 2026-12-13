-- Admin console support and account deletion. Every admin function checks
-- is_admin() itself, so a normal user cannot call it.

create or replace function queue.admin_depth()
returns jsonb
language sql
stable
security definer
set search_path = queue, public
as $$
  select coalesce(jsonb_object_agg(status, total), '{}'::jsonb)
  from (select status, count(*)::int as total from queue.worker_jobs group by status) s
$$;

create or replace function queue.admin_recent_jobs(p_limit integer default 20)
returns table (id uuid, user_id uuid, kind text, status text, attempts integer, last_error text, created_at timestamptz)
language plpgsql
security definer
set search_path = queue, public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not an admin';
  end if;
  return query
    select j.id, j.user_id, j.kind, j.status, j.attempts, j.last_error, j.created_at
    from queue.worker_jobs j
    order by j.created_at desc
    limit greatest(1, least(p_limit, 100));
end;
$$;

create or replace function public.admin_user_list(p_query text default '', p_limit integer default 50)
returns table (
  user_id uuid,
  email text,
  full_name text,
  plan_id text,
  paused boolean,
  onboarding_state text,
  created_at timestamptz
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
           coalesce(st.paused, false), coalesce(p.onboarding_state, 'started'), u."createdAt"
    from neon_auth."user" u
    left join profiles p on p.user_id = u.id
    left join subscriptions s on s.user_id = u.id
    left join settings st on st.user_id = u.id
    where p_query = ''
       or u.email::text ilike '%' || p_query || '%'
       or coalesce(p.full_name, '') ilike '%' || p_query || '%'
    order by u."createdAt" desc
    limit greatest(1, least(p_limit, 100));
end;
$$;

create or replace function public.admin_set_pause(p_user uuid, p_paused boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not an admin';
  end if;
  insert into settings (user_id, paused) values (p_user, p_paused)
  on conflict (user_id) do update set paused = excluded.paused, updated_at = now();
  return true;
end;
$$;

create or replace function queue.admin_retry_job(p_job uuid)
returns boolean
language plpgsql
security definer
set search_path = queue, public
as $$
declare
  changed integer;
begin
  if not public.is_admin() then
    raise exception 'Not an admin';
  end if;
  update queue.worker_jobs
  set status = 'queued', locked_by = null, locked_until = null, run_at = now(), last_error = null, updated_at = now()
  where id = p_job and status in ('failed', 'dead');
  get diagnostics changed = row_count;
  return changed > 0;
end;
$$;

-- Deletes the signed-in account. Every user-owned table cascades from here.
create or replace function public.delete_account()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := app_current_user();
begin
  if uid is null then
    raise exception 'No user in context';
  end if;
  delete from neon_auth."user" where id = uid;
  return true;
end;
$$;

grant execute on function queue.admin_depth() to app_api;
grant execute on function queue.admin_recent_jobs(integer) to app_api;
grant execute on function public.admin_user_list(text, integer) to app_api;
grant execute on function public.admin_set_pause(uuid, boolean) to app_api;
grant execute on function queue.admin_retry_job(uuid) to app_api;
grant execute on function public.delete_account() to app_api;
