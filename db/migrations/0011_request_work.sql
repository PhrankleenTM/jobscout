-- Generic queue request for the API. app_api has no direct access to the
-- queue schema, only to these narrow functions.
create or replace function queue.request_work(p_kind text)
returns uuid
language plpgsql
security definer
set search_path = public, queue
as $$
declare
  uid uuid := app_current_user();
  existing uuid;
  created uuid;
  prio integer;
begin
  if uid is null then
    raise exception 'No user in context';
  end if;
  if p_kind not in ('scan', 'apply', 'send', 'notify') then
    raise exception 'Unknown job kind %', p_kind;
  end if;
  if exists (select 1 from settings where user_id = uid and paused) then
    return null;
  end if;

  select id into existing
  from queue.worker_jobs
  where user_id = uid and kind = p_kind and status in ('queued', 'running')
  order by created_at
  limit 1;
  if existing is not null then
    return existing;
  end if;

  prio := case p_kind when 'send' then 100 when 'apply' then 90 when 'notify' then 80 else 60 end;
  insert into queue.worker_jobs (user_id, kind, payload, priority)
  values (uid, p_kind, jsonb_build_object('requested', true), prio)
  returning id into created;
  return created;
end;
$$;

grant execute on function queue.request_work(text) to app_api;
