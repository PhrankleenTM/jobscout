-- Paystack subscription state, so renewals, cancellations and failed payments
-- map back to a user without asking them to sign in again.
alter table subscriptions
  add column if not exists provider_subscription_code text,
  add column if not exists provider_email_token text,
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists last_payment_at timestamptz;

create unique index if not exists subscriptions_by_paystack_code
  on subscriptions (provider_subscription_code)
  where provider_subscription_code is not null;

-- Billing functions run as the table owner with no user session. The app roles
-- stay under the policies; only the owner may bypass them.
alter table subscriptions no force row level security;

-- The webhook has no session, so it maps a reference or subscription code to a user.
create or replace function user_for_billing_ref(p_ref text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select user_id from subscriptions
  where provider_ref = p_ref or provider_subscription_code = p_ref
  limit 1
$$;

-- subscription.create only carries the paying email.
create or replace function user_for_billing_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from neon_auth."user" where lower(email) = lower(p_email) limit 1
$$;

grant execute on function user_for_billing_ref(text) to app_api;
grant execute on function user_for_billing_email(text) to app_api;

-- A canceled or failed plan keeps its benefits until the paid period ends,
-- then drops back to free. The worker runs this every hour.
create or replace function downgrade_expired_subscriptions()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  changed int;
begin
  update subscriptions
  set plan_id = 'free',
      status = 'active',
      cancel_at_period_end = false,
      provider_ref = null,
      provider_subscription_code = null,
      provider_email_token = null,
      updated_at = now()
  where provider = 'paystack'
    and current_period_end is not null
    and current_period_end < now()
    and (status in ('canceled', 'past_due') or cancel_at_period_end);
  get diagnostics changed = row_count;
  return changed;
end;
$$;

grant execute on function downgrade_expired_subscriptions() to app_worker;
