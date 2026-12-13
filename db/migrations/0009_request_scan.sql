-- Lets the API request a scan without giving app_api access to the queue schema.
-- The function runs as its owner, uses the request's app.user_id, and never
-- creates a second queued or running scan for the same user.
create or replace function queue.request_scan()
returns uuid
language plpgsql
security definer
set search_path = public, queue
as $$
declare
  uid uuid := app_current_user();
  existing uuid;
  created uuid;
begin
  if uid is null then
    raise exception 'No user in context';
  end if;
  if exists (select 1 from settings where user_id = uid and paused) then
    return null;
  end if;

  select id into existing
  from queue.worker_jobs
  where user_id = uid and kind = 'scan' and status in ('queued', 'running')
  order by created_at
  limit 1;
  if existing is not null then
    return existing;
  end if;

  insert into queue.worker_jobs (user_id, kind, payload, priority)
  values (uid, 'scan', '{"requested": true}'::jsonb, 70)
  returning id into created;
  return created;
end;
$$;

grant execute on function queue.request_scan() to app_api;
