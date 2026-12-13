-- app_api may call queue.request_scan(), so it needs usage on the schema.
grant usage on schema queue to app_api;
