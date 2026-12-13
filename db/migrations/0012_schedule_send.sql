-- Daily work also includes auto-send for users who turned it on.
create or replace function queue.schedule_daily_scans()
returns integer
language plpgsql
security definer
set search_path = public, queue
as $$
declare
  scans integer := 0;
  sends integer := 0;
  today text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
begin
  insert into queue.worker_jobs (user_id, kind, payload, priority, idempotency_key)
  select s.user_id, 'scan', jsonb_build_object('scheduled', today), 60, 'scan-' || today
  from subscriptions s
  join settings st on st.user_id = s.user_id
  where s.status in ('trialing', 'active')
    and st.paused = false
  on conflict (user_id, kind, idempotency_key) where idempotency_key is not null do nothing;
  get diagnostics scans = row_count;

  insert into queue.worker_jobs (user_id, kind, payload, priority, idempotency_key)
  select s.user_id, 'send', jsonb_build_object('scheduled', today), 100, 'send-' || today
  from subscriptions s
  join settings st on st.user_id = s.user_id
  where s.status in ('trialing', 'active')
    and st.paused = false
    and st.auto_send_enabled
  on conflict (user_id, kind, idempotency_key) where idempotency_key is not null do nothing;
  get diagnostics sends = row_count;

  return scans + sends;
end;
$$;

grant execute on function queue.schedule_daily_scans() to app_worker;
