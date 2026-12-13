-- Founder metrics in one place. Security definer so admin totals can cross
-- users without weakening any row level security policy.
create or replace function public.admin_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public, queue
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not an admin';
  end if;

  select jsonb_build_object(
    'users', (select count(*) from profiles),
    'activePlans', (select count(*) from subscriptions where status = 'active'),
    'proUsers', (select count(*) from subscriptions where plan_id = 'pro' and status = 'active'),
    'jobs', (select count(*) from jobs),
    'shortlisted', (select count(*) from jobs where status = 'shortlisted'),
    'applications', (select count(*) from applications),
    'sent', (select count(*) from applications where status = 'sent'),
    'replied', (select count(*) from applications where status in ('replied', 'interview', 'offer')),
    'interviews', (select count(*) from applications where status = 'interview'),
    'offers', (select count(*) from applications where status = 'offer'),
    'openQuestions', (select count(*) from questions where status = 'open'),
    'aiCallsToday', (select coalesce(sum(quantity), 0) from usage_events where kind in ('ai_score', 'ai_tailor') and created_at > now() - interval '1 day'),
    'emails30d', (select coalesce(sum(quantity), 0) from usage_events where kind = 'email_send' and created_at > now() - interval '30 days'),
    'queue', queue.admin_depth(),
    'jobsByDay', (
      select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', n) order by day), '[]'::jsonb)
      from (
        select to_char(found_at at time zone 'Africa/Lagos', 'MM-DD') as day, count(*)::int as n
        from jobs where found_at > now() - interval '14 days'
        group by 1
      ) s
    ),
    'sentByDay', (
      select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', n) order by day), '[]'::jsonb)
      from (
        select to_char(sent_at at time zone 'Africa/Lagos', 'MM-DD') as day, count(*)::int as n
        from applications where sent_at > now() - interval '14 days'
        group by 1
      ) s
    )
  ) into result;

  return result;
end;
$$;

grant execute on function public.admin_metrics() to app_api;
