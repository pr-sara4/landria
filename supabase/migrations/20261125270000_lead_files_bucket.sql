insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lead-files', 'lead-files', false, 10485760,
  array['image/jpeg','image/png','image/webp','image/heic','application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

create policy lead_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'lead-files' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.sp_any(array['field','research'])));
create policy lead_files_select on storage.objects for select to authenticated
  using (bucket_id = 'lead-files' and ((select private.sp('research')) or ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.sp('field')))));
create policy lead_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'lead-files' and ((select private.sp('research')) or ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.sp('field')))));
