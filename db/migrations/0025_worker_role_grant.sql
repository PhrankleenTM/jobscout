-- The worker reuses the API login and switches to the worker role, so it can
-- read and claim queued jobs without giving the API direct access to the queue.
grant app_worker to app_api with set true, inherit true;
