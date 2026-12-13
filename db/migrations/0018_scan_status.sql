-- Lets the web app show what the last scan did, without opening the queue schema.
create or replace function queue.scan_status(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, queue
as $$
  select jsonb_build_object(
    'job', (
      select jsonb_build_object(
        'status', j.status,
        'created_at', j.created_at,
        'updated_at', j.updated_at,
        'error', j.last_error
      )
      from queue.worker_jobs j
      where j.user_id = p_user and j.kind = 'scan'
      order by j.created_at desc
      limit 1
    ),
    'found', (select count(*)::int from jobs where user_id = p_user and found_at > now() - interval '1 day'),
    'open', (select count(*)::int from jobs where user_id = p_user and status in ('new', 'review', 'shortlisted')),
    'paused', (select coalesce(paused, false) from settings where user_id = p_user)
  )
$$;

grant execute on function queue.scan_status(uuid) to app_api;
