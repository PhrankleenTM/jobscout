-- Staff accounts can be admins without the applicant pages.
alter table admins add column if not exists scope text not null default 'full'
  check (scope in ('full', 'admin_only'));
