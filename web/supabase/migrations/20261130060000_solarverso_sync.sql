-- Solarverso is read once a day and kept here.
--
-- A scheduled job (or an admin, by hand) reads Solarverso and hands the result
-- to `apply_solarverso_sync`; from then on the app answers from these columns
-- and never waits for Solarverso. Only the reminders robot and admins can write
-- them, and only through that function: it brings projects in line and adds the
-- ones under construction, and never removes or deactivates anything.
--
-- This migration only adds, or replaces an object keeping its signature and its
-- answer (`choosable_projects` only filters more): the app deployed before it
-- keeps working.

-- What Solarverso said last, already reduced by the server's parser to what the
-- app shows (current milestone, supplies, state, progress). Never identity
-- numbers or emails: the parser drops those before anything gets here.
alter table public.projects
  add column solarverso_snapshot jsonb check (jsonb_typeof(solarverso_snapshot) = 'object'),
  add column solarverso_synced_at timestamptz,
  -- Whether Solarverso has the project in construction. Existing projects are
  -- offered as before until the first read says otherwise.
  add column under_construction boolean not null default true,
  -- A copy always says when it was read, and a date is only ever for a copy: the
  -- app tells which projects the last read reached by that date.
  add constraint projects_solarverso_copy_dated
    check ((solarverso_snapshot is null) = (solarverso_synced_at is null));

-- One project per Discord thread: two would post their days into the same
-- thread, and the link to Solarverso, which matches by thread, could not tell
-- them apart. Checked on production before this migration: none shared one.
create unique index projects_discord_thread_id_key on public.projects (discord_thread_id)
  where discord_thread_id is not null;

-- ─── Bringing Solarverso in ──────────────────────────────────────────────────

-- p_projects: an array of at most 2.000 objects
--   { solarversoId, code, name, discordThreadId, site: { latitude, longitude } | null,
--     underConstruction, snapshot }
-- Each is matched to a project by solarverso_id; failing that, to a project not
-- linked yet, by discord_thread_id and then by code. An element whose thread or
-- code belongs to a project already linked to another Solarverso project is
-- skipped: two Solarverso projects sharing a thread (an extension that uses its
-- parent's) or a code must not take turns at one project, a day each. A match
-- gets its Solarverso link, site, construction flag and snapshot; its name,
-- code, thread and `active` are a person's and stay as they are. An element
-- with no match and under construction becomes a new project.
--
-- The robot's copy is trusted less than an admin's: the function cannot tell
-- whether what it is handed is what Solarverso said, and the robot's password
-- sits in the server's settings. So when the robot calls, a project it adds
-- comes in without a Discord thread (an admin gives it one: a thread decides
-- where the reports of whoever chooses that project are posted), and a site a
-- project already has is never moved — the robot only fills an empty one (null,
-- or (0, 0), which is how an unfilled one looks). An admin's call does both.
--
-- Definer rights because the robot writes no project; the first line is what
-- keeps everyone but an admin and the robot out.
create function public.apply_solarverso_sync(p_projects jsonb)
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
  v_site boolean;
  v_latitude double precision;
  v_longitude double precision;
  v_construction boolean;
  v_project uuid;
  v_rows integer;
  v_updated integer := 0;
  v_added integer := 0;
  v_now timestamptz := now();
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.is_reminder_bot()) then
    raise exception 'Solo un administrador o el robot trae lo de Solarverso.' using errcode = '42501';
  end if;
  if p_projects is null or jsonb_typeof(p_projects) <> 'array' then
    raise exception 'Se esperaba una lista de proyectos.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_projects) > 2000 then
    raise exception 'Demasiados proyectos en una sola entrega.' using errcode = '22023';
  end if;

  -- One run at a time: two overlapping runs would insert the same new project twice.
  perform pg_advisory_xact_lock(hashtextextended('apply_solarverso_sync', 0));

  for v_item in select value from jsonb_array_elements(p_projects)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or jsonb_typeof(v_item -> 'solarversoId') is distinct from 'number'
       or jsonb_typeof(v_item -> 'code') is distinct from 'string'
       or jsonb_typeof(v_item -> 'name') is distinct from 'string'
       or jsonb_typeof(v_item -> 'underConstruction') is distinct from 'boolean'
       or jsonb_typeof(v_item -> 'snapshot') is distinct from 'object'
       or coalesce(jsonb_typeof(v_item -> 'discordThreadId'), 'null') not in ('string', 'null')
       or coalesce(jsonb_typeof(v_item -> 'site'), 'null') not in ('object', 'null') then
      raise exception 'Un proyecto de Solarverso no tiene la forma esperada.' using errcode = '22023';
    end if;

    v_id := (v_item ->> 'solarversoId')::integer;
    v_code := v_item ->> 'code';
    v_name := v_item ->> 'name';
    v_thread := v_item ->> 'discordThreadId';
    v_construction := (v_item ->> 'underConstruction')::boolean;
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
      set
        solarverso_id = v_id,
        -- Solarverso without coordinates must not erase ones a person placed,
        -- and only an admin's copy moves a site that is already there.
        site_latitude = case
          when v_site and (v_admin or p.site_latitude is null or (p.site_latitude = 0 and p.site_longitude = 0))
          then v_latitude else p.site_latitude
        end,
        site_longitude = case
          when v_site and (v_admin or p.site_latitude is null or (p.site_latitude = 0 and p.site_longitude = 0))
          then v_longitude else p.site_longitude
        end,
        under_construction = v_construction,
        solarverso_snapshot = v_item -> 'snapshot',
        solarverso_synced_at = v_now
      where p.id = v_project;
      v_updated := v_updated + 1;
      v_project := null;
    elsif v_construction then
      insert into public.projects (
        code, name, solarverso_id, discord_thread_id, site_latitude, site_longitude,
        under_construction, solarverso_snapshot, solarverso_synced_at
      )
      values (
        v_code, v_name, v_id, case when v_admin then v_thread end,
        case when v_site then v_latitude end,
        case when v_site then v_longitude end,
        true, v_item -> 'snapshot', v_now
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

revoke execute on function public.apply_solarverso_sync(jsonb) from public, anon;
grant execute on function public.apply_solarverso_sync(jsonb) to authenticated;

-- ─── What «¿Cuál es tu obra?» offers ─────────────────────────────────────────
-- Only the projects Solarverso still has in construction, and that have a
-- Discord thread: a project the robot adds comes without one, and the reports
-- of whoever chose it would be saved, counted as sent and never posted. Whoever
-- already has one keeps reporting in it: this list is only for choosing. Same
-- signature and same answer: only the filter changes. choose_my_project picks
-- from this list, so neither can be chosen by calling it directly.

create or replace function public.choosable_projects()
returns table (id uuid, code text, name text)
language sql stable
security definer
set search_path = ''
as $$
  select p.id, p.code, p.name
  from public.projects p
  where p.active
    and not p.is_test
    and p.under_construction
    and p.discord_thread_id is not null
    and public.may_choose_project()
    and exists (
      select 1 from public.project_assignments a
      where a.user_id = auth.uid()
        and a.project_id = p.id
        and a.assigned_by is null
        and a.ended_by is null
    )
  order by p.code
$$;

revoke execute on function public.choosable_projects() from public, anon;
grant execute on function public.choosable_projects() to authenticated;
