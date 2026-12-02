-- The files of a visitors report: the bucket, and who may put files in it and read them.
--
-- THIS FILE IS TINY ON PURPOSE, like `20261202029000_oym_visit_storage`. `create policy` on
-- `storage.objects` takes an ACCESS EXCLUSIVE lock on it (measured), which waits for whatever is
-- reading or writing files and then holds every Storage read and write of the app (the
-- residents' photos included) until the transaction ends. So the policies live here, alone, and
-- the migration is applied in its OWN short transaction, with `lock_timeout` (see
-- docs/operacion.md): the lock lasts milliseconds. The big migration of visitors
-- (`20261202035000_oym_visitors`) does not touch `storage.objects`.
--
-- Locks on existing tables, all held until this migration commits:
--   * `storage.objects`: ACCESS EXCLUSIVE (two `create policy`); nothing is rewritten.
--   * `storage.buckets`: ROW EXCLUSIVE (one row inserted, or an existing row updated).
--   * Nothing else: no table of the app is touched and no function that exists is replaced. Both
--     functions created here are new, and `om_try_uuid` (`20261202029000`) is reused, not created.
--
-- ORDER, AND WHY TWO FUNCTIONS ARE HERE. The policies below call `can_write_visitor_report` and
-- `can_read_visitor_report`, so those two exist before the policies, and this migration runs BEFORE
-- the one that creates the tables they read (`20261202035000`). They are therefore plpgsql (its body
-- is read when it runs, not when it is created): the tables they name do not exist yet, and nothing
-- can call them before that migration, because the bucket has no file and no report exists. Until
-- `20261202035000` is applied both answer false (they look for the table first): an upload to this
-- bucket is DENIED, not an error, and nothing is shown. Applies on its own after `20261202029000` (it needs
-- `om_try_uuid`) and `20261202000000` (`is_supervisor`, `report_clock`).
--
-- Who reads (B.2 of the amendments): the person who reported, and whoever reads every report (the
-- office; the auditors are part of it). A regional leader, another resident or technician, the
-- robot and `anon` read no file. Never overwritten: no update policy exists.

-- Whether the report is the caller's own, or the caller reads every report. The folder of a file
-- is a report id; a name that is not a uuid is no report (null), never an error.
set local lock_timeout = '3s';

create function public.can_read_visitor_report(p_report_id uuid) returns boolean
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  -- The window between this migration and the one that creates the table DENIES, never errors.
  if to_regclass('public.om_visitor_reports') is null then
    return false;
  end if;
  return exists (
    select 1 from public.om_visitor_reports r
    where r.id = p_report_id and (r.reporter_id = auth.uid() or public.is_supervisor())
  );
end;
$$;

revoke execute on function public.can_read_visitor_report(uuid) from public, anon;
grant execute on function public.can_read_visitor_report(uuid) to authenticated;

-- The author, while the report is under 15 days old (OM_OPEN_DAYS): the time a phone without
-- signal has to deliver what it recorded. The files, the departure, the texts and the review of a
-- report use it too (counted from `reported_at`, the corrected time of the first tap).
create function public.can_write_visitor_report(p_report_id uuid) returns boolean
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if to_regclass('public.om_visitor_reports') is null then
    return false;
  end if;
  return exists (
    select 1 from public.om_visitor_reports r
    where r.id = p_report_id
      and r.reporter_id = auth.uid()
      and r.reported_at >= public.report_clock() - interval '15 days'
  );
end;
$$;

revoke execute on function public.can_write_visitor_report(uuid) from public, anon;
grant execute on function public.can_write_visitor_report(uuid) to authenticated;

-- The bucket: files live at <report_id>/<media_id>.<ext>, so the first folder is what the policies
-- check against. Private, 4 MB a file (the server's own limit), and only the types the server
-- writes: a photo (always a JPEG, rewritten without metadata by the server) and the two audio types
-- the native app records, the same as `visit-media` (`features/visits/media.ts`; a test keeps them
-- in step). An existing bucket of that name is made private too.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('visitor-media', 'visitor-media', false, 4194304,
        array['image/jpeg', 'audio/webm', 'audio/mp4'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
update storage.buckets set public = false where id = 'visitor-media';

-- Upload: only the author, only into his own report's folder (one level, no more), only a name the
-- server writes (`<report>/<file>.<ext>`, both uuids, one of the extensions it uses), only while
-- the report is under 15 days old. `case` keeps one bucket's rules from ever running on another
-- bucket's objects.
create policy visitor_media_objects_insert on storage.objects for insert to authenticated
  with check (
    case when bucket_id = 'visitor-media'
      then name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webm|m4a)$'
        and public.can_write_visitor_report(public.om_try_uuid((storage.foldername(name))[1]))
      else false
    end
  );

-- Read: the author of the report, and whoever reads every report.
create policy visitor_media_objects_select on storage.objects for select to authenticated
  using (
    case when bucket_id = 'visitor-media'
      then public.can_read_visitor_report(public.om_try_uuid((storage.foldername(name))[1]))
      else false
    end
  );
