-- The files of the visit report: the bucket, and who may put files in it and read them.
--
-- THIS FILE IS TINY ON PURPOSE. `create policy` on `storage.objects` takes an ACCESS EXCLUSIVE
-- lock on it (measured), which waits for whatever is reading or writing files and then holds
-- every Storage read and write of the app (the residents' photos included) until the
-- transaction ends. So the policies live here, alone, and the migration is applied in its OWN
-- short transaction, with `lock_timeout` (see docs/operacion.md): the lock lasts milliseconds.
-- The big migration of the report (`20261202030000_oym_visit_report`) does not touch
-- `storage.objects`, and neither this one touches any table of the report.
--
-- Locks, all held until this migration commits:
--   * `storage.objects`: ACCESS EXCLUSIVE (two `create policy`); nothing is rewritten.
--   * `storage.buckets`: ROW EXCLUSIVE (one row inserted, or an existing row updated).
--   * Nothing else: no table of the app, no function that exists is replaced. The function
--     created here (`om_try_uuid`) is new.
-- Applies on its own: it needs `can_write_visit` (`20261202020000_oym_visits`) and nothing of
-- `20261202030000`. The visitors migration (`20261202035000_oym_visitors`) reuses `om_try_uuid`.

-- A folder name that is not a uuid is not a visit (null), never an error: a policy that
-- raised on someone else's object would break reading the whole table of objects.
create function public.om_try_uuid(p_text text) returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  return p_text::uuid;
exception when others then
  return null;
end;
$$;

revoke execute on function public.om_try_uuid(text) from public, anon;
grant execute on function public.om_try_uuid(text) to authenticated;

-- The bucket: files live at <visit_id>/<media_id>.<ext>, so the first folder is what the
-- policies check against. Private, 4 MB a file (the server's own limit), and only the types the
-- server writes: a photo (always a JPEG, rewritten without metadata by the server) and the audio
-- types of `features/reports/media.ts`. An existing bucket of that name is made private too.
-- Never overwritten: no update policy exists.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('visit-media', 'visit-media', false, 4194304,
        array['image/jpeg', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
update storage.buckets set public = false where id = 'visit-media';

-- Upload: only the author, only into his own visit's folder (one level, no more), only a name
-- the server writes (`<visit>/<file>.<ext>`, both uuids, one of the extensions it uses), only
-- while the visit is under 15 days old. `case` keeps one bucket's rules from ever running on
-- another bucket's objects. The extensions are those of `mediaExtension` for a JPEG photo and
-- the audio types (a test keeps them in step).
create policy visit_media_objects_insert on storage.objects for insert to authenticated
  with check (
    case when bucket_id = 'visit-media'
      then name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webm|m4a|ogg|mp3)$'
        and public.can_write_visit(public.om_try_uuid((storage.foldername(name))[1]))
      else false
    end
  );

-- Read: the author of the visit, and whoever reads every visit.
create policy visit_media_objects_select on storage.objects for select to authenticated
  using (
    case when bucket_id = 'visit-media'
      then public.is_supervisor() or exists (
        select 1 from public.om_visits v
        where v.id = public.om_try_uuid((storage.foldername(name))[1]) and v.technician_id = auth.uid()
      )
      else false
    end
  );
