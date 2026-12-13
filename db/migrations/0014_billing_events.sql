-- Billing events from the payment provider, kept for idempotency and audit.
create table billing_events (
  id text primary key,
  provider text not null default 'paystack',
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

grant select, insert on billing_events to app_api;

-- The webhook has no session, so it maps a payment reference back to its user.
create or replace function user_for_billing_ref(p_ref text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select user_id from subscriptions where provider_ref = p_ref limit 1
$$;

grant execute on function user_for_billing_ref(text) to app_api;
