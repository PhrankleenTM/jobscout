-- The API connects as app_api, which does not bypass RLS.
-- Grant it access to tables created by later migrations too.
alter default privileges in schema public
  grant select, insert, update, delete on tables to app_api;

alter default privileges in schema public
  grant usage, select on sequences to app_api;

grant execute on function app_current_user() to app_api;
