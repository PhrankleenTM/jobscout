-- The screenshot of the filled form, so the applicant can inspect it before approving submit.
alter table apply_tasks add column if not exists screenshot bytea;
