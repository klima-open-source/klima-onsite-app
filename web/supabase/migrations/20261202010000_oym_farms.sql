-- Farms for O&M technicians: the ones already in operation, a point an admin can
-- correct, and the zones each technician covers.
--
-- Additive only: nothing that exists changes its signature or its body, and
-- the daily copy's function is not touched (its body differs between a snapshot
-- of the code and production, and copying the wrong one would undo «Sigue en
-- obra»). Farms that operate enter through a function of their own, called right
-- after the daily copy. A farm in operation is never offered to a resident:
-- `choosable_projects` still asks for `under_construction`, the reminders go to
-- people assigned to a project, and a new farm has nobody.
--
-- Locks on existing tables: `projects` takes a brief ACCESS EXCLUSIVE lock for
-- the new column (constant default: no rewrite) and a SHARE lock while the
-- partial index on `in_operation` is built (no row has the flag yet, so the
-- index starts empty). Every other object here is new.

-- ─── Which farms operate ─────────────────────────────────────────────────────

set local lock_timeout = '3s';

alter table public.projects add column in_operation boolean not null default false;
create index projects_in_operation_idx on public.projects (in_operation) where in_operation;

-- ─── Zones of each technician ────────────────────────────────────────────────

create table public.om_regions (
  user_id uuid not null references auth.users (id) on delete cascade,
  region public.region not null,
  assigned_by uuid not null references auth.users (id),
  assigned_at timestamptz not null default now(),
  primary key (user_id, region)
);

create index om_regions_region_idx on public.om_regions (region);
create index om_regions_assigned_by_idx on public.om_regions (assigned_by);

alter table public.om_regions enable row level security;
create policy om_regions_select on public.om_regions for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());
revoke all on public.om_regions from anon;
revoke insert, update, delete, truncate on public.om_regions from authenticated;

-- ─── Corrections of a farm's point ───────────────────────────────────────────

-- Only appended, with a reason and the author. The effective point is the last
-- row; without one, Solarverso's. `projects.site_*` is never touched, so what
-- residents' reports are stamped against does not move and the daily copy never
-- overwrites a correction.
create table public.om_farm_points (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_m integer not null check (radius_m between 100 and 2000),
  reason text not null check (char_length(btrim(reason, E' \t\n\r')) between 3 and 300),
  set_by uuid not null references auth.users (id),
  set_by_name text not null check (char_length(set_by_name) between 1 and 120),
  set_at timestamptz not null default now(),
  check (not (latitude = 0 and longitude = 0))
);

create index om_farm_points_project_set_idx on public.om_farm_points (project_id, set_at desc);
create index om_farm_points_set_by_idx on public.om_farm_points (set_by);

alter table public.om_farm_points enable row level security;
create policy om_farm_points_select on public.om_farm_points for select to authenticated
  using (public.is_supervisor());
revoke all on public.om_farm_points from anon;
revoke insert, update, delete, truncate on public.om_farm_points from authenticated;

-- The server's service key is never used here: nothing planned needs it to write
-- these tables, and the corrections are only appended by `set_farm_point`.
-- (Where the role does not exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.om_regions, public.om_farm_points from service_role;
  end if;
end $$;

-- ─── Bringing in the farms that operate ──────────────────────────────────────

-- p_farms: an array of at most 2.000 objects
--   { solarversoId, code, name, discordThreadId, site: { latitude, longitude } | null,
--     inOperation, snapshot }
-- Matched the way the daily copy matches (solarverso_id; failing that, thread
-- and then code; one whose thread or code belongs to a project already linked
-- to another Solarverso project is skipped). A match only gets `in_operation`:
-- its name, code, thread, site, snapshot and whether it is under construction
-- are the copy's and a person's. With no match and operating, it is added
-- active, out of construction, with its site and snapshot; its Discord thread
-- only when an admin calls (the robot's copy is trusted less, like the copy's).
-- Nothing is ever removed or deactivated.
--
-- A farm that comes in is stamped with the time of the read that just ran (the
-- newest `solarverso_synced_at` there is), not with this transaction's clock:
-- the schedule keeps only the rows of the newest stamp, and a later stamp on
-- the new farms alone would hide every other project from it.
--
-- A thread is only ever a string of digits, and a bad one never aborts the run:
-- it is ignored. A matched farm that operates, is not under construction (nor kept
-- in works) and has no thread gets the one Solarverso gives it when an admin
-- calls, provided no other project already uses it. The thread of a work is a
-- person's to put, as always.
create function public.apply_operating_farms(p_farms jsonb)
returns table (updated integer, added integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_id integer;
  v_code text;
  v_name text;
  v_thread text;
  v_operating boolean;
  v_site boolean;
  v_latitude double precision;
  v_longitude double precision;
  v_project uuid;
  v_rows integer;
  v_updated integer := 0;
  v_added integer := 0;
  v_now timestamptz := coalesce((select max(p.solarverso_synced_at) from public.projects p), now());
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.is_reminder_bot()) then
    raise exception 'Solo un administrador o el robot trae las granjas en operación.' using errcode = '42501';
  end if;
  if p_farms is null or jsonb_typeof(p_farms) <> 'array' then
    raise exception 'Se esperaba una lista de granjas.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_farms) > 2000 then
    raise exception 'Demasiadas granjas en una sola entrega.' using errcode = '22023';
  end if;

  -- One run at a time: two overlapping runs would insert the same farm twice.
  perform pg_advisory_xact_lock(hashtextextended('apply_operating_farms', 0));

  for v_item in select value from jsonb_array_elements(p_farms)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or jsonb_typeof(v_item -> 'solarversoId') is distinct from 'number'
       or jsonb_typeof(v_item -> 'code') is distinct from 'string'
       or jsonb_typeof(v_item -> 'name') is distinct from 'string'
       or jsonb_typeof(v_item -> 'inOperation') is distinct from 'boolean'
       or jsonb_typeof(v_item -> 'snapshot') is distinct from 'object'
       or coalesce(jsonb_typeof(v_item -> 'discordThreadId'), 'null') not in ('string', 'null')
       or coalesce(jsonb_typeof(v_item -> 'site'), 'null') not in ('object', 'null')
       or (
         jsonb_typeof(v_item -> 'site') = 'object'
         and (
           jsonb_typeof(v_item #> '{site,latitude}') is distinct from 'number'
           or jsonb_typeof(v_item #> '{site,longitude}') is distinct from 'number'
         )
       ) then
      raise exception 'Una granja de Solarverso no tiene la forma esperada.' using errcode = '22023';
    end if;

    v_id := (v_item ->> 'solarversoId')::integer;
    v_code := v_item ->> 'code';
    v_name := v_item ->> 'name';
    v_thread := v_item ->> 'discordThreadId';
    v_operating := (v_item ->> 'inOperation')::boolean;
    v_site := jsonb_typeof(v_item -> 'site') = 'object';
    v_latitude := (v_item #>> '{site,latitude}')::double precision;
    v_longitude := (v_item #>> '{site,longitude}')::double precision;

    select p.id into v_project from public.projects p where p.solarverso_id = v_id;
    if v_project is null then
      -- Its thread or its code is already another Solarverso project's: skipped.
      continue when exists (
        select 1 from public.projects p
        where p.solarverso_id is not null
          and (p.discord_thread_id = v_thread or p.code = v_code)
      );
      select p.id into v_project from public.projects p where p.discord_thread_id = v_thread;
      if v_project is null then
        select p.id into v_project from public.projects p where p.code = v_code;
      end if;
    end if;

    if v_project is not null then
      update public.projects p
      set in_operation = v_operating,
          discord_thread_id = case
            when v_admin and v_operating and not p.under_construction
              and p.discord_thread_id is null and v_thread ~ '^[0-9]+$'
              and not exists (select 1 from public.projects o where o.discord_thread_id = v_thread)
            then v_thread else p.discord_thread_id
          end
      where p.id = v_project
        and (
          p.in_operation is distinct from v_operating
          or (
            v_admin and v_operating and not p.under_construction
            and p.discord_thread_id is null and v_thread ~ '^[0-9]+$'
          )
        );
      v_updated := v_updated + 1;
      v_project := null;
    elsif v_operating then
      insert into public.projects (
        code, name, solarverso_id, discord_thread_id, site_latitude, site_longitude,
        under_construction, in_operation, solarverso_snapshot, solarverso_synced_at
      )
      values (
        v_code, v_name, v_id, case when v_admin and v_thread ~ '^[0-9]+$' then v_thread end,
        case when v_site then v_latitude end,
        case when v_site then v_longitude end,
        false, true, v_item -> 'snapshot', v_now
      )
      -- Its code or its thread taken meanwhile by someone else's hand: not added.
      on conflict do nothing;
      get diagnostics v_rows = row_count;
      v_added := v_added + v_rows;
    end if;
  end loop;

  return query select v_updated, v_added;
end;
$$;

revoke execute on function public.apply_operating_farms(jsonb) from public, anon;
grant execute on function public.apply_operating_farms(jsonb) to authenticated;

-- ─── Zones ───────────────────────────────────────────────────────────────────

-- Replaces the zones of one technician. Only an admin, and only for an account
-- whose role is `tecnico_oym`: nobody gives himself zones.
create function public.set_om_regions(p_user_id uuid, p_regions public.region[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador asigna las zonas de un técnico.' using errcode = '42501';
  end if;
  if p_user_id is null or p_regions is null or array_position(p_regions, null) is not null then
    raise exception 'Faltan datos de las zonas.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.raw_app_meta_data ->> 'role' = 'tecnico_oym'
  ) then
    raise exception 'Esa persona no es técnico de O&M.' using errcode = '22023';
  end if;

  delete from public.om_regions where user_id = p_user_id;
  insert into public.om_regions (user_id, region, assigned_by)
  select p_user_id, r, auth.uid() from (select distinct unnest(p_regions) as r) regions;
end;
$$;

revoke execute on function public.set_om_regions(uuid, public.region[]) from public, anon;
grant execute on function public.set_om_regions(uuid, public.region[]) to authenticated;

-- ─── A farm's point ──────────────────────────────────────────────────────────

-- Appends a correction. The author is whoever calls, taken from the session;
-- the reason is mandatory (the table's check refuses a blank one). The radius
-- is 100 to 2.000 m per farm (OM_DEFAULT_RADIUS_M, 300, when nobody corrected it).
create function public.set_farm_point(
  p_project_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_radius_m integer,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador corrige el punto de una granja.' using errcode = '42501';
  end if;
  if p_project_id is null or p_latitude is null or p_longitude is null or p_radius_m is null then
    raise exception 'Faltan datos del punto.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.active) then
    raise exception 'Esa granja no existe o no está activa.' using errcode = '22023';
  end if;

  insert into public.om_farm_points (
    project_id, latitude, longitude, radius_m, reason, set_by, set_by_name, set_at
  ) values (
    p_project_id, p_latitude, p_longitude, p_radius_m, coalesce(p_reason, ''),
    auth.uid(), left(public.author_display_name(), 120), clock_timestamp()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.set_farm_point(uuid, double precision, double precision, integer, text)
  from public, anon;
grant execute on function public.set_farm_point(uuid, double precision, double precision, integer, text)
  to authenticated;

-- The point a farm is judged against: the last correction; without one,
-- Solarverso's site with OM_DEFAULT_RADIUS_M (300). A missing site, or (0, 0),
-- is no point: no rows. Internal: only other definer functions call it.
create function public.om_effective_point(p_project_id uuid)
returns table (latitude double precision, longitude double precision, radius_m integer, point_id uuid)
language sql stable
security definer
set search_path = ''
as $$
  with corrected as (
    select f.latitude, f.longitude, f.radius_m, f.id as point_id
    from public.om_farm_points f
    where f.project_id = p_project_id
    order by f.set_at desc, f.id desc
    limit 1
  )
  select c.latitude, c.longitude, c.radius_m, c.point_id from corrected c
  union all
  select p.site_latitude, p.site_longitude, 300, null::uuid
  from public.projects p
  where p.id = p_project_id
    and not exists (select 1 from corrected)
    and p.site_latitude is not null
    and p.site_longitude is not null
    and not (p.site_latitude = 0 and p.site_longitude = 0)
$$;

revoke execute on function public.om_effective_point(uuid) from public, anon, authenticated;

-- ─── What a technician may visit ─────────────────────────────────────────────

-- Active farms, by code, at most 500. A normal account never sees a test farm
-- and a demo account sees only those. Nothing of Solarverso's snapshot, thread
-- or people: `projects` itself stays closed to a technician. `in_my_regions` is
-- true for a farm of one of his zones and for one with no region.
create function public.visitable_farms()
returns table (
  id uuid, code text, name text, region public.region,
  in_operation boolean, under_construction boolean,
  latitude double precision, longitude double precision, radius_m integer,
  in_my_regions boolean
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_om_technician() then
    return;
  end if;

  return query
  select
    p.id, p.code, p.name, p.region,
    p.in_operation, p.under_construction,
    e.latitude, e.longitude, coalesce(e.radius_m, 300),
    p.region is null or exists (
      select 1 from public.om_regions r where r.user_id = auth.uid() and r.region = p.region
    )
  from public.projects p
  left join lateral public.om_effective_point(p.id) e on true
  where p.active and p.is_test = public.is_demo_account()
  order by p.code
  limit 500;
end;
$$;

revoke execute on function public.visitable_farms() from public, anon;
grant execute on function public.visitable_farms() to authenticated;

-- ─── The admin's list of points ──────────────────────────────────────────────

-- Active farms with their effective point and who last corrected it; the ones
-- with no point first, then by code.
create function public.managed_farm_points(p_limit integer, p_offset integer)
returns table (
  project_id uuid, code text, name text, in_operation boolean, region public.region,
  latitude double precision, longitude double precision, radius_m integer,
  corrected_by text, corrected_at timestamptz
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador ve los puntos de las granjas.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;

  return query
  select
    p.id, p.code, p.name, p.in_operation, p.region,
    e.latitude, e.longitude, e.radius_m,
    c.set_by_name, c.set_at
  from public.projects p
  left join lateral public.om_effective_point(p.id) e on true
  left join public.om_farm_points c on c.id = e.point_id
  where p.active and not p.is_test
  order by (e.latitude is null) desc, p.code
  limit p_limit offset p_offset;
end;
$$;

revoke execute on function public.managed_farm_points(integer, integer) from public, anon;
grant execute on function public.managed_farm_points(integer, integer) to authenticated;
