-- «Foto del día»: one photo a day of the same spot of each obra, so that over the weeks the frames line up into a
-- time-lapse (the «fotograma»).
--
-- WHAT IS STORED. A point (`photo_points`): up to 3 active ones per project, each with a name, an optional hint, and
-- the path of its reference photo. A frame (`photo_frames`): one photo of a point, with who took it and when. A frame
-- records project, point, person, time and the file: NO coordinate, and the files carry none either (the server
-- rewrites every photo without metadata before it is kept: `photo-privacy.ts`). The files live in the bucket of the
-- reports, `report-media`, under `<project>/photo-points/<point>/…`: its policies already say who may put files in a
-- project's folder (whoever reports there) and who may read them, so no policy of `storage.objects` is touched here.
--
-- THE DAY. `taken_on` is the Bogotá date of `taken_at`, written by the database; whatever the client sends for it is
-- overwritten. `taken_at` itself is the phone's capture time, accepted inside the window reports use (not more than
-- 10 minutes ahead, not older than 15 days). The first frame accepted for a point on a day has `first_of_day`: it is
-- the one that covers the day, the one that is published to Discord, and a partial unique index allows exactly one.
-- Later frames of the day are kept as well.
--
-- WHO. Read: whoever the office is (`is_supervisor`) and the people assigned to the project today (not the grace
-- period of an ended assignment, not the terrain: a point is one obra's). Create a point: the project's resident, or
-- an admin. Rename or retire: an admin. Add a frame: a resident, SST or storekeeper assigned to the project. Nobody
-- deletes: there is no grant and no policy for it. A retired point keeps its frames.
--
-- Locks on existing tables, held until the migration commits: `projects` and `auth.users` SHARE ROW EXCLUSIVE while the
-- foreign keys are created. Nothing is rewritten. Run it in its own transaction.

set local lock_timeout = '3s';

create type public.photo_framing as enum ('same', 'different');

-- ─── Who is asking ───────────────────────────────────────────────────────────

-- Assigned to this project today: exactly it.
create function public.is_assigned_to_project(p_project_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.project_assignments a
    where a.project_id = p_project_id and a.user_id = auth.uid() and a.ended_at is null
  )
$$;

revoke execute on function public.is_assigned_to_project(uuid) from public, anon;
grant execute on function public.is_assigned_to_project(uuid) to authenticated;

-- The people who are asked for the photo: the three reporting roles, assigned to the project.
create function public.can_take_photo_frame(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in ('residente', 'sst', 'almacenista') and public.is_assigned_to_project(p_project_id)
$$;

revoke execute on function public.can_take_photo_frame(uuid) from public, anon;
grant execute on function public.can_take_photo_frame(uuid) to authenticated;

-- Who creates points and changes their reference: the project's resident, or an admin.
create function public.can_set_photo_point(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select public.is_admin() or (public.jwt_role() = 'residente' and public.is_assigned_to_project(p_project_id))
$$;

revoke execute on function public.can_set_photo_point(uuid) from public, anon;
grant execute on function public.can_set_photo_point(uuid) to authenticated;

-- ─── Points ──────────────────────────────────────────────────────────────────

create table public.photo_points (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  hint text check (hint is null or char_length(btrim(hint)) between 1 and 80),
  reference_path text not null,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  -- The composite key the frames point at, so a frame can never name a point of another project.
  unique (id, project_id),
  check (starts_with(reference_path, project_id::text || '/photo-points/' || id::text || '/'))
);

create index photo_points_project_idx on public.photo_points (project_id, created_at);
create index photo_points_created_by_idx on public.photo_points (created_by);
-- Two active points of one obra do not share a name.
create unique index photo_points_active_name_idx
  on public.photo_points (project_id, lower(btrim(name))) where retired_at is null;

alter table public.photo_points enable row level security;

create policy photo_points_select on public.photo_points for select to authenticated
  using (public.is_supervisor() or public.is_assigned_to_project(project_id));
create policy photo_points_insert on public.photo_points for insert to authenticated
  with check (created_by = auth.uid() and public.can_set_photo_point(project_id));
create policy photo_points_update on public.photo_points for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.photo_points from public, anon, authenticated;
grant select on public.photo_points to authenticated;
grant insert (id, project_id, name, hint, reference_path) on public.photo_points to authenticated;
-- Renaming and retiring. The reference changes only through `set_photo_point_reference`.
grant update (name, hint, retired_at) on public.photo_points to authenticated;

-- At most 3 active points per project, in the function the insert (and an un-retiring) goes through: one at a time
-- per project, so two at once cannot both take the last place.
create function public.assert_photo_point_room() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.retired_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.retired_at is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('photo_points:' || new.project_id::text, 0));
  if (select count(*) from public.photo_points p
      where p.project_id = new.project_id and p.retired_at is null and p.id <> new.id) >= 3 then
    raise exception 'Esta obra ya tiene 3 puntos de foto.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function public.assert_photo_point_room() from public, anon, authenticated;

create trigger photo_points_room before insert or update of retired_at on public.photo_points
  for each row execute function public.assert_photo_point_room();

-- ─── Frames ──────────────────────────────────────────────────────────────────

create table public.photo_frames (
  -- Made by the phone with the photo, so a retry of the upload is the same frame.
  id uuid primary key,
  point_id uuid not null,
  project_id uuid not null,
  taken_on date not null,
  taken_at timestamptz not null,
  taken_by uuid not null default auth.uid() references auth.users (id),
  taker_name text not null,
  framing public.photo_framing not null,
  first_of_day boolean not null,
  storage_path text not null,
  created_at timestamptz not null default now(),
  -- Set once the first frame of the day has been posted to the obra's thread.
  discord_message_id text,
  published_at timestamptz,
  foreign key (point_id, project_id) references public.photo_points (id, project_id),
  check (taken_on = (taken_at at time zone 'America/Bogota')::date),
  check (starts_with(storage_path, project_id::text || '/photo-points/' || point_id::text || '/')),
  check (published_at is null or first_of_day),
  check ((published_at is null) = (discord_message_id is null))
);

-- One covering frame per point and day, whatever the order they arrive in.
create unique index photo_frames_first_of_day_idx on public.photo_frames (point_id, taken_on) where first_of_day;
create index photo_frames_point_taken_idx on public.photo_frames (point_id, taken_at);
create index photo_frames_project_idx on public.photo_frames (project_id);
create index photo_frames_taken_by_idx on public.photo_frames (taken_by);
-- The ones still to post.
create index photo_frames_unpublished_idx on public.photo_frames (project_id, taken_at)
  where first_of_day and published_at is null;

alter table public.photo_frames enable row level security;

create policy photo_frames_select on public.photo_frames for select to authenticated
  using (public.is_supervisor() or public.is_assigned_to_project(project_id));
create policy photo_frames_insert on public.photo_frames for insert to authenticated
  with check (taken_by = auth.uid() and public.can_take_photo_frame(project_id));
-- No update and no delete policy: a frame is never changed by a person. Its publication is marked by
-- `mark_photo_frame_published`.

revoke all on public.photo_frames from public, anon, authenticated;
grant select on public.photo_frames to authenticated;
grant insert (id, point_id, project_id, taken_at, framing, storage_path) on public.photo_frames to authenticated;

-- What the database decides about a frame, whatever the client said: who took it, when it counts (Bogotá date of
-- the capture time, which must be plausible), that the point is active, and whether it is the first of its day.
create function public.photo_frames_decide() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
begin
  -- A retry of a frame already kept: the insert is skipped, and it is not judged again (a late retry is never refused).
  if exists (select 1 from public.photo_frames f where f.id = new.id) then
    return null;
  end if;
  if new.taken_at > v_now + interval '10 minutes' then
    raise exception 'La foto trae una hora futura.' using errcode = '22023';
  end if;
  if new.taken_at < v_now - interval '15 days' then
    raise exception 'La foto es demasiado antigua.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.photo_points p
    where p.id = new.point_id and p.project_id = new.project_id and p.retired_at is null
  ) then
    raise exception 'Este punto de foto ya no está activo.' using errcode = '22023';
  end if;

  new.taken_by := auth.uid();
  new.taker_name := public.author_display_name();
  new.taken_on := (new.taken_at at time zone 'America/Bogota')::date;
  new.first_of_day := false;
  new.discord_message_id := null;
  new.published_at := null;

  perform pg_advisory_xact_lock(hashtextextended('photo_frames:' || new.point_id::text || ':' || new.taken_on::text, 0));
  new.first_of_day := not exists (
    select 1 from public.photo_frames f where f.point_id = new.point_id and f.taken_on = new.taken_on
  );
  return new;
end;
$$;

revoke execute on function public.photo_frames_decide() from public, anon, authenticated;

create trigger photo_frames_decide before insert on public.photo_frames
  for each row execute function public.photo_frames_decide();

-- ─── Functions ───────────────────────────────────────────────────────────────

-- The points the caller is asked about today, in the project she is assigned to, and whether each is covered
-- today (the Bogotá day). The project comes from her assignment, never from the request. Runs with her rights.
create function public.my_photo_points()
returns table (id uuid, project_id uuid, name text, hint text, covered boolean, today date)
language sql stable
set search_path = ''
as $$
  select p.id, p.project_id, p.name, p.hint,
         exists (
           select 1 from public.photo_frames f
           where f.point_id = p.id and f.taken_on = (public.report_clock() at time zone 'America/Bogota')::date
         ),
         (public.report_clock() at time zone 'America/Bogota')::date
  from public.photo_points p
  where p.retired_at is null and public.is_assigned_to_project(p.project_id)
  order by p.created_at, p.id
$$;

revoke execute on function public.my_photo_points() from public, anon;
grant execute on function public.my_photo_points() to authenticated;

-- Makes a frame of the point its reference photo («Usar esta como referencia»): the project's resident or an admin.
-- The frames stay as they are, and so does the old reference file.
create function public.set_photo_point_reference(p_point_id uuid, p_frame_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_path text;
begin
  select p.project_id into v_project from public.photo_points p where p.id = p_point_id and p.retired_at is null;
  if v_project is null or not public.can_set_photo_point(v_project) then
    raise exception 'No puedes cambiar la referencia de este punto.' using errcode = '42501';
  end if;
  select f.storage_path into v_path from public.photo_frames f where f.id = p_frame_id and f.point_id = p_point_id;
  if v_path is null then
    raise exception 'Esa foto no es de este punto.' using errcode = '22023';
  end if;
  update public.photo_points set reference_path = v_path where id = p_point_id;
end;
$$;

revoke execute on function public.set_photo_point_reference(uuid, uuid) from public, anon;
grant execute on function public.set_photo_point_reference(uuid, uuid) to authenticated;

-- Notes that the first frame of a day went out to Discord, once: whoever may take frames in its project marks it (a
-- later frame retries an earlier one that did not go out).
create function public.mark_photo_frame_published(p_frame_id uuid, p_message_id text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
begin
  select f.project_id into v_project from public.photo_frames f where f.id = p_frame_id;
  if v_project is null or not public.can_take_photo_frame(v_project) then
    raise exception 'No puedes marcar esta foto.' using errcode = '42501';
  end if;
  update public.photo_frames
  set discord_message_id = left(p_message_id, 40), published_at = now()
  where id = p_frame_id and first_of_day and published_at is null;
end;
$$;

revoke execute on function public.mark_photo_frame_published(uuid, text) from public, anon;
grant execute on function public.mark_photo_frame_published(uuid, text) to authenticated;
