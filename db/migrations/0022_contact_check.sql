-- Tracks the one-time page check that works out how to apply to a job.
-- The marker stops a page with no contact details from being retried forever.
alter table jobs add column if not exists contact_checked_at timestamptz;
alter table jobs add column if not exists contact_attempts integer not null default 0;

create index if not exists jobs_contact_pending
  on jobs (user_id, found_at)
  where contact_checked_at is null;
