-- AI call reservations. A security definer function counts usage across every
-- user, so the API and the worker share one Gemini budget.
create or replace function public.reserve_ai_call(p_user uuid, p_kind text, p_per_minute integer, p_per_day integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day integer;
  v_minute integer;
  v_user_hour integer;
  v_user_cap integer;
  v_id uuid;
begin
  if p_user is null then
    raise exception 'No user';
  end if;
  if p_kind not in ('ai_score', 'ai_tailor') then
    raise exception 'Unknown AI kind %', p_kind;
  end if;

  -- One reservation at a time keeps the counts and the insert consistent.
  perform pg_advisory_xact_lock(hashtext('gemini-budget'));

  select count(*) filter (where created_at > now() - interval '1 day'),
         count(*) filter (where created_at > now() - interval '1 minute')
    into v_day, v_minute
  from usage_events
  where kind in ('ai_score', 'ai_tailor');

  select count(*) into v_user_hour
  from usage_events
  where user_id = p_user and kind in ('ai_score', 'ai_tailor') and created_at > now() - interval '1 hour';

  select coalesce(
    (select (pl.limits->>'aiCallsPerHour')::int
     from subscriptions s join plans pl on pl.id = s.plan_id
     where s.user_id = p_user),
    20
  ) into v_user_cap;

  if v_day >= p_per_day then
    return jsonb_build_object(
      'allowed', false,
      'reason', format('The AI has used its %s calls for today. Scoring resumes after midnight UTC.', p_per_day),
      'usedToday', v_day, 'dailyCap', p_per_day
    );
  end if;
  if v_minute >= p_per_minute then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'The AI is busy right now. Try again in a minute.',
      'usedToday', v_day, 'dailyCap', p_per_day
    );
  end if;
  if v_user_hour >= v_user_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', format('Your plan allows %s AI calls an hour. Try again later.', v_user_cap),
      'usedToday', v_day, 'dailyCap', p_per_day
    );
  end if;

  insert into usage_events (user_id, kind, quantity, unit, metadata)
  values (p_user, p_kind, 1, 'call', jsonb_build_object('source', 'ai_budget'))
  returning id into v_id;

  return jsonb_build_object('allowed', true, 'reservationId', v_id, 'usedToday', v_day + 1, 'dailyCap', p_per_day);
end;
$$;

create or replace function public.release_ai_call(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from usage_events where id = p_id and metadata->>'source' = 'ai_budget';
$$;

grant execute on function public.reserve_ai_call(uuid, text, integer, integer) to app_api, app_worker;
grant execute on function public.release_ai_call(uuid) to app_api, app_worker;
