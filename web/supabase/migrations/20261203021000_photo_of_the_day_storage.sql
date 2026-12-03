-- The files of «Foto del día»: the bucket, and who may put files in it, read them and clean up after a refusal.
--
-- THIS FILE IS TINY ON PURPOSE, like `20261202029000_oym_visit_storage`: `create policy` on `storage.objects` takes an
-- ACCESS EXCLUSIVE lock on it, which waits for whatever is reading or writing files and then holds every Storage read
-- and write of the app until the transaction ends. So the policies live here, alone, in their own short transaction
-- with `lock_timeout`. Locks, held until it commits: `storage.objects` ACCESS EXCLUSIVE (three `create policy`);
-- `storage.buckets` ROW EXCLUSIVE (one row). Nothing else; no existing policy is altered, so the reports' bucket is
-- exactly as it was.
--
-- THE POLICIES MIRROR THE TABLES' EXACTLY, and nothing wider: the bucket is not the reports', so the grace period
-- of an ended assignment, the terrain and the regional leader do not come in. Files live at
-- `<project>/<point>/frame-<id>.jpg` (a frame) and `<project>/<point>/ref-<id>.jpg` (a reference).
--   * read: the office and the people assigned to the project today (`is_supervisor`, `is_assigned_to_project`);
--   * write a frame: whoever may take frames in that project (`can_take_photo_frame`), into an active point;
--   * write a reference: whoever may create points there (`can_set_photo_point`: the resident, an admin);
--   * delete: only the uploader's own file — her person's, from any account she has held (`my_accounts()`) — that
--     no row names (the cleanup after the database refused a frame).
-- Never overwritten: there is no update policy. It needs `20261203020000_photo_of_the_day` (the functions),
-- `my_accounts` (`20261203000000_cedula_accounts`) and `om_try_uuid` (`20261202029000`).

set local lock_timeout = '3s';

-- Private, 4 MB a file, JPEG only (the server rewrites every photo as one). An existing bucket of the name is made
-- private too.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photo-day', 'photo-day', false, 4194304, array['image/jpeg'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
update storage.buckets set public = false where id = 'photo-day';

create policy photo_day_objects_select on storage.objects for select to authenticated
  using (
    case when bucket_id = 'photo-day'
      then public.is_supervisor() or public.is_assigned_to_project(public.om_try_uuid((storage.foldername(objects.name))[1]))
      else false
    end
  );

create policy photo_day_objects_insert on storage.objects for insert to authenticated
  with check (
    case when bucket_id = 'photo-day'
      then objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(frame|ref)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
        and case when split_part(objects.name, '/', 3) like 'ref-%'
              -- A reference is uploaded before its point exists (the point is made from the uploaded file).
              then public.can_set_photo_point(public.om_try_uuid((storage.foldername(objects.name))[1]))
              else public.can_take_photo_frame(public.om_try_uuid((storage.foldername(objects.name))[1]))
                and exists (
                  select 1 from public.photo_points p
                  where p.id = public.om_try_uuid((storage.foldername(objects.name))[2])
                    and p.project_id = public.om_try_uuid((storage.foldername(objects.name))[1])
                    and p.retired_at is null
                )
            end
      else false
    end
  );

create policy photo_day_objects_delete on storage.objects for delete to authenticated
  using (
    case when bucket_id = 'photo-day'
      then owner_id in (select a::text from public.my_accounts() a)
        and not exists (select 1 from public.photo_frames f where f.storage_path = objects.name)
        and not exists (select 1 from public.photo_points p where p.reference_path = objects.name)
      else false
    end
  );
