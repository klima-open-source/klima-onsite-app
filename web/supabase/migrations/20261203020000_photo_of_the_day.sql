-- «Foto del día»: one photo a day of the same spot of each obra, so that over the weeks the frames line up into a
-- time-lapse (the «fotograma»).
--
-- WHAT IS STORED. A point (`photo_points`): up to 3 active ones per project, each with a name, an optional hint, and
-- the path of its reference photo. A frame (`photo_frames`): one photo of a point, with who took it and when. A frame
-- records project, point, person, time and the file: NO coordinate. The files live in their own bucket, `photo-day`
-- (`20261203021000_photo_of_the_day_storage`), whose policies mirror the table policies exactly: no grace period, no
-- terrain, no leader. The server rewrites every photo without metadata before it stores it (`photo-privacy.ts`) and
-- again before it serves or posts it; the database cannot read bytes, so what it guarantees is who may write and
-- read, and that a row only ever names an object the caller put in that project's folder.
--
-- THE ONLY DOORS. Nobody inserts a row of either table directly: there is no insert grant and no insert policy.
-- `create_photo_point` and `add_photo_frame` check the caller, the project, the prefix and that the object exists
-- and is the caller's, and are idempotent on the id the phone made (a retry after a lost answer is the same row, and
-- the same id of someone else is answered as nothing, never as «it exists»).
--
-- THE DAY. A frame that arrives within 30 minutes of its capture time was sent online: the server takes ITS OWN
-- receive time, and `taken_on` is the Bogotá date of that. A frame that waited longer (the outbox with no signal) is
-- `late`: the capture time is accepted only if it is not more than 10 minutes ahead and not older than 15 days, and
-- it counts for its own day. The first frame accepted for a point on a day has `first_of_day` — the one that covers
-- the day — and a partial unique index allows exactly one: a late frame never takes it from an existing one, and one
-- for a day with no frame becomes that day's. A late first frame older than 2 days is never posted to Discord.
--
-- PUBLISHING. The first frame of a day is posted to the obra's thread once: it is claimed first
-- (`claim_photo_frame_publication`, one caller wins, a claim older than 5 minutes may be taken again), posted, then
-- marked. After 5 claims a frame is set aside (`publish_gave_up_at`) and no longer retried.
--
-- WHO. Read: whoever the office is (`is_supervisor`) and the people assigned to the project today (not the grace
-- period of an ended assignment, not the terrain: a point is one obra's). Create a point: the project's resident, or
-- an admin. Rename or retire: an admin. Add a frame: a resident, SST or storekeeper assigned to the project. Nobody
-- deletes: there is no grant and no policy for it. A retired point keeps its frames.
--
-- Locks on existing tables, held until the migration commits: `projects` and `auth.users` SHARE ROW EXCLUSIVE while the
-- foreign keys are created. Nothing is rewritten. Run it in its own transaction, and the storage migration after it.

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

-- Who may publish a frame to the obra's thread: whoever may take frames there, and an admin (who reopens a frame that
-- was set aside).
create function public.can_publish_photo_frame(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select public.is_admin() or public.can_take_photo_frame(p_project_id)
$$;

revoke execute on function public.can_publish_photo_frame(uuid) from public, anon;
grant execute on function public.can_publish_photo_frame(uuid) to authenticated;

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
  check (starts_with(reference_path, project_id::text || '/' || id::text || '/'))
);

create index photo_points_project_idx on public.photo_points (project_id, created_at);
create index photo_points_created_by_idx on public.photo_points (created_by);
-- Two active points of one obra do not share a name.
create unique index photo_points_active_name_idx
  on public.photo_points (project_id, lower(btrim(name))) where retired_at is null;

alter table public.photo_points enable row level security;

create policy photo_points_select on public.photo_points for select to authenticated
  using (public.is_supervisor() or public.is_assigned_to_project(project_id));
-- No insert policy and no insert grant: `create_photo_point` is the door.
create policy photo_points_update on public.photo_points for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.photo_points from public, anon, authenticated;
grant select on public.photo_points to authenticated;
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
    raise exception 'Esta obra ya tiene 3 puntos de foto.' using errcode = '23514', detail = 'too_many_points';
  end if;
  return new;
end;
$$;

revoke execute on function public.assert_photo_point_room() from public, anon, authenticated;

create trigger photo_points_room before insert or update of retired_at on public.photo_points
  for each row execute function public.assert_photo_point_room();

-- Whether the caller put this object in the photo bucket: Storage records who uploaded it. «The caller» is her
-- PERSON: any account she has ever held (`my_accounts()`), so a person who entered on a new phone still owns what her
-- old phone uploaded — and nobody else does (an account serves one person for life). A plpgsql body is read when it
-- runs, so this migration needs the bucket (the next one) only once someone calls it.
create function public.owns_photo_object(p_path text) returns boolean
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  return exists (
    select 1 from storage.objects o
    where o.bucket_id = 'photo-day' and o.name = p_path
      and o.owner_id in (select a::text from public.my_accounts() a)
  );
end;
$$;

revoke execute on function public.owns_photo_object(text) from public, anon;
grant execute on function public.owns_photo_object(text) to authenticated;

-- Creates a point with the reference photo the caller already uploaded into the project's folder
-- (`<project>/<point>/ref-<id>.jpg`). The project's resident, or an admin. The same id again is the same point; the
-- id of someone else's is answered as a refusal, never as «it exists».
create function public.create_photo_point(
  p_id uuid, p_project_id uuid, p_name text, p_hint text, p_reference_path text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creator uuid;
begin
  if not public.can_set_photo_point(p_project_id) then
    raise exception 'No puedes crear puntos de foto en esta obra.' using errcode = '42501';
  end if;
  select p.created_by into v_creator from public.photo_points p where p.id = p_id;
  if found then
    -- Hers if any account of her person created it (a retry from a new phone is the same point).
    if v_creator in (select public.my_accounts()) then
      return;
    end if;
    raise exception 'No puedes crear puntos de foto en esta obra.' using errcode = '42501';
  end if;
  if not starts_with(p_reference_path, p_project_id::text || '/' || p_id::text || '/ref-')
     or not public.owns_photo_object(p_reference_path) then
    raise exception 'La foto de referencia no está subida.' using errcode = '22023', detail = 'photo_missing';
  end if;
  insert into public.photo_points (id, project_id, name, hint, reference_path, created_by)
  values (p_id, p_project_id, p_name, nullif(btrim(p_hint), ''), p_reference_path, auth.uid());
end;
$$;

revoke execute on function public.create_photo_point(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.create_photo_point(uuid, uuid, text, text, text) to authenticated;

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
  -- Waited in the phone's outbox: its capture time is the phone's word, and it never counts as today's.
  late boolean not null,
  storage_path text not null,
  created_at timestamptz not null default now(),
  -- Posting the first frame of a day to the obra's thread: claimed, posted, marked.
  publish_claimed_at timestamptz,
  publish_attempts smallint not null default 0,
  -- Set aside: no longer retried (too many failures, or too old to be posted).
  publish_gave_up_at timestamptz,
  -- Who holds the claim: only she may release it or mark the frame.
  publish_claimed_by uuid,
  -- An admin reopened a frame that was set aside: recorded, never undone.
  publish_reopened_at timestamptz,
  publish_reopened_by uuid references auth.users (id),
  discord_message_id text,
  published_at timestamptz,
  foreign key (point_id, project_id) references public.photo_points (id, project_id),
  check (taken_on = (taken_at at time zone 'America/Bogota')::date),
  check (starts_with(storage_path, project_id::text || '/' || point_id::text || '/frame-')),
  check (published_at is null or first_of_day),
  check ((published_at is null) = (discord_message_id is null)),
  check (publish_gave_up_at is null or published_at is null)
);

-- One covering frame per point and day, whatever the order they arrive in.
create unique index photo_frames_first_of_day_idx on public.photo_frames (point_id, taken_on) where first_of_day;
create index photo_frames_point_taken_idx on public.photo_frames (point_id, taken_at);
create index photo_frames_project_idx on public.photo_frames (project_id);
create index photo_frames_taken_by_idx on public.photo_frames (taken_by);
create index photo_frames_reopened_by_idx on public.photo_frames (publish_reopened_by) where publish_reopened_by is not null;
-- The ones still to post.
create index photo_frames_unpublished_idx on public.photo_frames (project_id, publish_attempts, taken_at)
  where first_of_day and published_at is null and publish_gave_up_at is null;

alter table public.photo_frames enable row level security;

create policy photo_frames_select on public.photo_frames for select to authenticated
  using (public.is_supervisor() or public.is_assigned_to_project(project_id));
-- No insert, update or delete policy and no such grant: `add_photo_frame` is the only door, and the publication is
-- marked by the functions below.

revoke all on public.photo_frames from public, anon, authenticated;
grant select on public.photo_frames to authenticated;

-- Whether this frame id is already stored AND is the caller's — her person's, whichever account of hers sent it
-- (`my_accounts()`; `taken_by` stays the account that acted): the server asks it before anything else, so a retry
-- after a lost answer is answered «already stored» even if the person was moved or the point retired meanwhile — as long as
-- the retry comes from the account she holds now. From a phone that was replaced (an account that is no longer her binding,
-- which reads nothing) the answer is a refusal, not «already stored». It says nothing about anyone else's frames.
create function public.photo_frame_is_mine(p_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.photo_frames f where f.id = p_id and f.taken_by in (select public.my_accounts()))
$$;

revoke execute on function public.photo_frame_is_mine(uuid) from public, anon;
grant execute on function public.photo_frame_is_mine(uuid) to authenticated;

-- Adds a frame whose photo the caller already uploaded (`<project>/<point>/frame-<id>.jpg`). A resident, SST or
-- storekeeper assigned to the project. The day, the author and whether it covers its day are decided here (see the
-- head of this file). The same id of the same person is a retry and does nothing; the id of anyone else's, or of a
-- point the caller may not use, is the same refusal, so no id can be probed.
create function public.add_photo_frame(
  p_id uuid, p_point_id uuid, p_framing public.photo_framing, p_taken_at timestamptz, p_storage_path text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_project uuid;
  v_retired timestamptz;
  v_late boolean;
  v_at timestamptz;
  v_day date;
  v_first boolean;
begin
  select p.project_id, p.retired_at into v_project, v_retired from public.photo_points p where p.id = p_point_id;
  if v_project is null or not public.can_take_photo_frame(v_project) then
    raise exception 'No puedes mandar fotos a este punto.' using errcode = '42501';
  end if;
  if exists (select 1 from public.photo_frames f where f.id = p_id) then
    if exists (select 1 from public.photo_frames f
               where f.id = p_id and f.taken_by in (select public.my_accounts()) and f.point_id = p_point_id) then
      return;
    end if;
    -- The same answer as a photo that is not hers: nothing says whether the id is taken.
    raise exception 'La foto no está subida.' using errcode = '22023', detail = 'photo_missing';
  end if;
  if v_retired is not null then
    raise exception 'Este punto de foto ya no está activo.' using errcode = '22023', detail = 'point_retired';
  end if;
  if p_taken_at > v_now + interval '10 minutes' then
    raise exception 'La hora del teléfono no es correcta.' using errcode = '22023', detail = 'time_future';
  end if;
  if p_taken_at < v_now - interval '15 days' then
    raise exception 'La foto es demasiado antigua.' using errcode = '22023', detail = 'too_old';
  end if;
  if not starts_with(p_storage_path, v_project::text || '/' || p_point_id::text || '/frame-')
     or not public.owns_photo_object(p_storage_path) then
    raise exception 'La foto no está subida.' using errcode = '22023', detail = 'photo_missing';
  end if;

  v_late := p_taken_at < v_now - interval '30 minutes';
  v_at := case when v_late then p_taken_at else v_now end;
  v_day := (v_at at time zone 'America/Bogota')::date;

  perform pg_advisory_xact_lock(hashtextextended('photo_frames:' || p_point_id::text || ':' || v_day::text, 0));
  v_first := not exists (select 1 from public.photo_frames f where f.point_id = p_point_id and f.taken_on = v_day);

  insert into public.photo_frames (
    id, point_id, project_id, taken_on, taken_at, taken_by, taker_name, framing, first_of_day, late, storage_path,
    publish_gave_up_at
  )
  values (
    p_id, p_point_id, v_project, v_day, v_at, v_uid, public.author_display_name(), p_framing, v_first, v_late,
    p_storage_path,
    -- A late first frame of a day older than 2 days is kept and never posted.
    case when v_first and v_late and v_day < (v_now at time zone 'America/Bogota')::date - 2 then v_now end
  )
  on conflict (id) do nothing;
end;
$$;

revoke execute on function public.add_photo_frame(uuid, uuid, public.photo_framing, timestamptz, text) from public, anon;
grant execute on function public.add_photo_frame(uuid, uuid, public.photo_framing, timestamptz, text) to authenticated;

-- ─── Functions ───────────────────────────────────────────────────────────────

-- The points the caller is asked about today, in the project she is assigned to (a person has one assignment in
-- force: `project_assignments_one_active_idx`), and whether each is covered today (the Bogotá day). The project
-- comes from her assignment, never from the request. `reference_key` names the reference photo's version, so a
-- phone that has it does not fetch it again. Runs with her rights.
create function public.my_photo_points()
returns table (id uuid, project_id uuid, name text, hint text, covered boolean, today date, reference_key text)
language sql stable
set search_path = ''
as $$
  select p.id, p.project_id, p.name, p.hint,
         exists (
           select 1 from public.photo_frames f
           where f.point_id = p.id and f.taken_on = (public.report_clock() at time zone 'America/Bogota')::date
         ),
         (public.report_clock() at time zone 'America/Bogota')::date,
         substring(p.reference_path from '([^/]+)\.jpg$')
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
    raise exception 'Esa foto no es de este punto.' using errcode = '22023', detail = 'photo_missing';
  end if;
  update public.photo_points set reference_path = v_path where id = p_point_id;
end;
$$;

revoke execute on function public.set_photo_point_reference(uuid, uuid) from public, anon;
grant execute on function public.set_photo_point_reference(uuid, uuid) to authenticated;

-- Claims the right to post a frame: exactly one caller gets `true`, until the claim is older than 5 minutes (the
-- caller died) and then the next one. After 5 claims a frame is set aside and nobody gets it again.
create function public.claim_photo_frame_publication(p_frame_id uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_project uuid;
  v_claimed integer;
begin
  select f.project_id into v_project from public.photo_frames f where f.id = p_frame_id;
  if v_project is null or not public.can_publish_photo_frame(v_project) then
    raise exception 'No puedes publicar esta foto.' using errcode = '42501';
  end if;
  update public.photo_frames
  set publish_claimed_at = v_now, publish_claimed_by = auth.uid(), publish_attempts = publish_attempts + 1
  where id = p_frame_id and first_of_day and published_at is null and publish_gave_up_at is null
    and publish_attempts < 5
    and (publish_claimed_at is null or publish_claimed_at < v_now - interval '5 minutes');
  get diagnostics v_claimed = row_count;
  if v_claimed = 0 then
    update public.photo_frames set publish_gave_up_at = v_now
    where id = p_frame_id and first_of_day and published_at is null and publish_gave_up_at is null
      and publish_attempts >= 5;
  end if;
  return v_claimed = 1;
end;
$$;

revoke execute on function public.claim_photo_frame_publication(uuid) from public, anon;
grant execute on function public.claim_photo_frame_publication(uuid) to authenticated;

-- A post that failed gives its claim back, so the next try need not wait for it to go stale.
create function public.release_photo_frame_claim(p_frame_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
begin
  select f.project_id into v_project from public.photo_frames f where f.id = p_frame_id;
  if v_project is null or not public.can_publish_photo_frame(v_project) then
    raise exception 'No puedes publicar esta foto.' using errcode = '42501';
  end if;
  -- Only whoever holds the claim gives it back.
  update public.photo_frames set publish_claimed_at = null, publish_claimed_by = null
  where id = p_frame_id and published_at is null and publish_claimed_by = auth.uid();
end;
$$;

revoke execute on function public.release_photo_frame_claim(uuid) from public, anon;
grant execute on function public.release_photo_frame_claim(uuid) to authenticated;

-- Notes that a frame went out to Discord: only by the one who holds its claim, and only a message id as Discord
-- writes them. Once.
create function public.mark_photo_frame_published(p_frame_id uuid, p_message_id text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
begin
  select f.project_id into v_project from public.photo_frames f where f.id = p_frame_id;
  if v_project is null or not public.can_publish_photo_frame(v_project) or p_message_id !~ '^[0-9]{5,25}$' then
    raise exception 'No puedes marcar esta foto.' using errcode = '42501';
  end if;
  -- Only a frame whose claim the caller holds.
  update public.photo_frames
  set discord_message_id = p_message_id, published_at = public.report_clock(), publish_claimed_at = null,
      publish_claimed_by = null
  where id = p_frame_id and first_of_day and published_at is null and publish_claimed_by = auth.uid();
end;
$$;

revoke execute on function public.mark_photo_frame_published(uuid, text) from public, anon;
grant execute on function public.mark_photo_frame_published(uuid, text) to authenticated;

-- Reopens a frame that was set aside (it failed 5 times, or it was too old to be posted): an admin's decision, and
-- recorded. The count starts again; the next frame of the obra, or the admin's own request, posts it.
create function public.reopen_photo_frame_publication(p_frame_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede publicar de nuevo.' using errcode = '42501';
  end if;
  update public.photo_frames
  set publish_gave_up_at = null, publish_attempts = 0, publish_claimed_at = null, publish_claimed_by = null,
      publish_reopened_at = public.report_clock(), publish_reopened_by = auth.uid()
  where id = p_frame_id and first_of_day and published_at is null and publish_gave_up_at is not null;
end;
$$;

revoke execute on function public.reopen_photo_frame_publication(uuid) from public, anon;
grant execute on function public.reopen_photo_frame_publication(uuid) to authenticated;
