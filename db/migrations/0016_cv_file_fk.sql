-- A composite foreign key with plain ON DELETE SET NULL would also null
-- applications.user_id, which is not allowed. Only the file id should clear.
alter table applications drop constraint if exists applications_cv_file_id_user_id_fkey;
alter table applications add constraint applications_cv_file_id_user_id_fkey
  foreign key (cv_file_id, user_id) references cv_files (id, user_id)
  on delete set null (cv_file_id);
