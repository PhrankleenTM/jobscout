-- A "sending" state blocks a crash retry from sending twice.
alter table applications drop constraint if exists applications_status_check;
alter table applications add constraint applications_status_check
  check (status in ('draft','approved','sending','sent','replied','interview','offer','rejected','skipped'));

alter table applications add column if not exists sent_to text;
