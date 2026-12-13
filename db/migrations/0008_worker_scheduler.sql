-- Daily scan scheduling for every active user. The function runs as its owner
-- so it can read subscriptions across users, but it only inserts queue rows.
create or replace function queue.schedule_daily_scans()
returns integer
language plpgsql
security definer
set search_path = public, queue
as $$
declare
  inserted integer := 0;
  today text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
begin
  insert into queue.worker_jobs (user_id, kind, payload, priority, idempotency_key)
  select s.user_id, 'scan', jsonb_build_object('scheduled', today), 60, 'scan-' || today
  from subscriptions s
  join settings st on st.user_id = s.user_id
  where s.status in ('trialing', 'active')
    and st.paused = false
  on conflict (user_id, kind, idempotency_key) where idempotency_key is not null do nothing;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

grant execute on function queue.schedule_daily_scans() to app_worker;
