-- The SST and the storekeeper report on their project (identidad-cuentas-reporte §3.9, TS.1).
--
-- Two roles join the ones that report by audio: `sst` (safety and health at work) and `almacenista`
-- (the storekeeper). Like `tecnico_oym`, a role is text in `app_metadata`, not an enum type, so nothing
-- here changes a type. Each of them works on one project, given by an admin through `assign_project` as a
-- resident's is (an assignment is what `can_report_in` and `is_project_member` read: they report there and
-- read their terrain, with the policies as they are). The Operario and the vigilante never get one: they do
-- not report, and a project would open the site's reports to them (they go in the site's crew, TC.1).
--
-- What keeps its meaning: the weekly table counts the residents, regional leaders and admins with a project
-- and nobody else (their reports never count for anyone in it); the reminders go to each role at its own
-- moments: a resident at all three, an SST in the morning and the afternoon (one at midday counts but is not
-- asked for), a storekeeper once a day, in the afternoon, unless he sent the day's report from 11:00.
--
-- Functions only, replaced with the same signature and the same answer for everyone who had one: no table,
-- type or policy changes, so the code deployed before it keeps working. Run it in its own transaction
-- (`begin; <this file>; commit;`); its first statement sets `lock_timeout` for it. (Run outside a
-- transaction, as the local test does, that statement only warns.) It locks nothing but the functions.

set local lock_timeout = '3s';

-- ─── The roles of the app ────────────────────────────────────────────────────
-- The one list (deny by default): any other role, or none, is not one.
create or replace function public.has_app_role() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in (
    'admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'tecnico_oym', 'sst', 'almacenista'
  )
$$;

-- ─── Assigning ───────────────────────────────────────────────────────────────
-- As before, for the two roles that now report as well.
create or replace function public.assign_project(p_user_id uuid, p_project_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_name text;
  v_current uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador asigna obras.' using errcode = '42501';
  end if;

  -- One change at a time per person: two admins saving at once end up with one project, not an error.
  perform pg_advisory_xact_lock(hashtextextended('project_assignments:' || p_user_id::text, 0));

  select u.raw_app_meta_data ->> 'role', public.account_name(u.raw_app_meta_data, u.email)
  into v_role, v_name
  from auth.users u
  where u.id = p_user_id;

  if v_role is null or v_role not in ('residente', 'lider_regional', 'admin', 'sst', 'almacenista') then
    raise exception 'Solo quien reporta lleva obra: residentes, líderes regionales, administradores, SST y almacenistas.'
      using errcode = '22023';
  end if;
  if p_project_id is not null
     and not exists (select 1 from public.projects p where p.id = p_project_id and p.active) then
    raise exception 'La obra no existe o ya no está activa.' using errcode = '22023';
  end if;

  select a.project_id into v_current
  from public.project_assignments a
  where a.user_id = p_user_id and a.ended_at is null;

  if v_current is not distinct from p_project_id then
    return;
  end if;

  update public.project_assignments
  set ended_at = now(), ended_by = auth.uid()
  where user_id = p_user_id and ended_at is null;

  if p_project_id is not null then
    insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
    values (p_user_id, v_name, p_project_id, auth.uid());
  end if;
end;
$$;

revoke execute on function public.assign_project(uuid, uuid) from public, anon;
grant execute on function public.assign_project(uuid, uuid) to authenticated;

-- The admin's list, with the SST and the storekeepers: everyone who can be given a project from that screen.
create or replace function public.assignable_people(p_limit integer, p_offset integer)
returns table (
  user_id uuid,
  name text,
  role text,
  project_id uuid,
  project_code text,
  project_name text,
  assigned_at timestamptz,
  assigned_by_name text
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador ve las asignaciones.' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    public.account_name(u.raw_app_meta_data, u.email),
    u.raw_app_meta_data ->> 'role',
    p.id,
    p.code,
    p.name,
    a.assigned_at,
    case when b.id is not null then public.account_name(b.raw_app_meta_data, b.email) end
  from auth.users u
  left join public.project_assignments a on a.user_id = u.id and a.ended_at is null
  left join public.projects p on p.id = a.project_id
  left join auth.users b on b.id = a.assigned_by
  where u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional', 'sst', 'almacenista')
  order by (a.id is not null), public.account_name(u.raw_app_meta_data, u.email), u.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$$;

revoke execute on function public.assignable_people(integer, integer) from public, anon;
grant execute on function public.assignable_people(integer, integer) to authenticated;

-- ─── The weekly table ────────────────────────────────────────────────────────
-- As before: the people in it are the residents, regional leaders and admins with a project, and only
-- their own reports count. What changes is who may read it: the SST and the storekeepers as well (they
-- hold `ranking:read`). Neither of them is ever a row of it.
create or replace function public.weekly_compliance(p_date date)
returns table (
  user_id uuid,
  full_name text,
  project_code text,
  covered integer,
  possible integer,
  streak integer,
  today_moments public.report_moment[]
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_monday date := date_trunc('week', p_date)::date;
  v_since date := p_date - 366;
begin
  if public.jwt_role() not in ('admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'sst', 'almacenista') then
    raise exception 'Solo quien usa la app ve la tabla de la semana.' using errcode = '42501';
  end if;

  return query
  with people as (
    select a.user_id as person, public.account_name(u.raw_app_meta_data, u.email) as name, p.code
    from public.project_assignments a
    join auth.users u on u.id = a.user_id
    join public.projects p on p.id = a.project_id
    where a.ended_at is null
      and p.active
      and not p.is_test
      and u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional', 'admin')
  ),
  -- Each day and moment someone reported in, on a real project, once.
  sent as (
    select distinct r.author_id as person, r.report_date as day, r.moment
    from public.reports r
    join public.projects p on p.id = r.project_id
    where r.author_id in (select pe.person from people pe)
      and not p.is_test
      and r.report_date between v_since and p_date
  ),
  full_days as (
    select s.person, s.day
    from sent s
    where extract(isodow from s.day) < 7
    group by s.person, s.day
    having count(*) = 3
  ),
  -- The last working day before p_date that was not full.
  last_gap as (
    select pe.person, max(h.day) as day
    from people pe
    cross join (
      select v_since + i as day
      from generate_series(0, p_date - 1 - v_since) as t (i)
      where extract(isodow from v_since + i) < 7
    ) h
    where not exists (select 1 from full_days f where f.person = pe.person and f.day = h.day)
    group by pe.person
  ),
  -- The week's 18 moments, Monday to Saturday.
  week as (
    select v_monday + i as day, m.moment
    from generate_series(0, 5) as t (i)
    cross join unnest(enum_range(null::public.report_moment)) as m (moment)
  ),
  -- A moment was someone's when a project of theirs (a real one) was in force
  -- during it, or when they reported in it.
  theirs as (
    select pe.person, count(*) as moments
    from people pe
    join week w on exists (
        select 1
        from public.project_assignments a
        join public.projects p on p.id = a.project_id
        where a.user_id = pe.person
          and not p.is_test
          and (w.day, w.moment)
            >= ((a.assigned_at at time zone 'America/Bogota')::date, public.moment_of(a.assigned_at))
          and (
            a.ended_at is null
            or (w.day, w.moment)
              <= ((a.ended_at at time zone 'America/Bogota')::date, public.moment_of(a.ended_at))
          )
      )
      or exists (select 1 from sent s where s.person = pe.person and s.day = w.day and s.moment = w.moment)
    group by pe.person
  )
  select
    pe.person,
    pe.name,
    pe.code,
    (select count(*) from sent s
      where s.person = pe.person and s.day >= v_monday and extract(isodow from s.day) < 7)::integer,
    coalesce((select t.moments from theirs t where t.person = pe.person), 0)::integer,
    (select count(*) from full_days f
      where f.person = pe.person
        and f.day > coalesce((select g.day from last_gap g where g.person = pe.person), v_since - 1))::integer,
    coalesce(
      (select array_agg(s.moment order by s.moment) from sent s where s.person = pe.person and s.day = p_date),
      '{}'
    )
  from people pe
  order by pe.name, pe.person;
end;
$$;

revoke execute on function public.weekly_compliance(date) from public, anon;
grant execute on function public.weekly_compliance(date) to authenticated;

-- ─── Reminders by moment ─────────────────────────────────────────────────────
-- Who to remind of the report of `p_moment` on `p_date`, each role at its own moments:
--   residente, lider_regional, admin   the three, as before: whoever sent none of that moment;
--   sst                                the morning and the afternoon: whoever sent none of that moment;
--   almacenista                        the afternoon only: whoever sent none from 11:00 (midday or afternoon),
--                                      the window of the one report a day — one of the morning is not it.
-- Everything else as before: an assignment in force on an active, real project under construction; a report
-- saved and not published yet counts; a claimed slot is not pending; one row per subscription with the
-- first name and the project's code and name, nothing more. Definer rights because it reads people,
-- assignments and reports of every project; the first line keeps anyone but the robot out.
create or replace function public.pending_moment_reminders(p_date date, p_moment public.report_moment)
returns table (
  user_id uuid,
  first_name text,
  project_code text,
  project_name text,
  endpoint text,
  p256dh text,
  auth text
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede leer esto.' using errcode = '42501';
  end if;

  return query
  select
    a.user_id,
    -- The first word of the name an admin set; never the email.
    split_part(trim(coalesce(u.raw_app_meta_data ->> 'name', '')), ' ', 1),
    p.code,
    p.name,
    s.endpoint,
    s.p256dh,
    s.auth
  from public.project_assignments a
  join auth.users u on u.id = a.user_id
  join public.projects p on p.id = a.project_id
  join public.push_subscriptions s on s.user_id = a.user_id
  cross join lateral (select u.raw_app_meta_data ->> 'role' as role) who
  where a.ended_at is null
    -- The roles that write reports, each at its own moments: anyone else could not send it anyway.
    and (
      who.role in ('residente', 'lider_regional', 'admin')
      or (who.role = 'sst' and p_moment in ('manana', 'tarde'))
      or (who.role = 'almacenista' and p_moment = 'tarde')
    )
    and p.active
    and not p.is_test
    and p.under_construction
    and not exists (
      select 1 from public.reports r
      where r.author_id = a.user_id
        and r.report_date = p_date
        and (r.moment = p_moment or (who.role = 'almacenista' and r.moment = 'mediodia'))
    )
    and not exists (
      select 1 from public.reminder_claims c
      where c.user_id = a.user_id
        and c.reminder_date = p_date
        and c.slot = p_moment::text::public.reminder_slot
    )
  order by a.user_id, s.created_at;
end;
$$;

revoke execute on function public.pending_moment_reminders(date, public.report_moment) from public, anon;
grant execute on function public.pending_moment_reminders(date, public.report_moment) to authenticated;
