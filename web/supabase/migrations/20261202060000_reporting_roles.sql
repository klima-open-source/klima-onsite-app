-- The SST and the storekeeper report on their project (identidad-cuentas-reporte §3.9, TS.1).
--
-- Two roles join the ones that report by audio: `sst` (safety and health at work) and `almacenista`
-- (the storekeeper). Like `tecnico_oym`, a role is text in `app_metadata`, not an enum type, so nothing
-- here changes a type. Each of them works on one project, given by an admin through `assign_project` as a
-- resident's is (an assignment is what `can_report_in` and `is_project_member` read: they report there and
-- read their terrain, with the policies as they are). The Operario and the vigilante never get one: they do
-- not report, and a project would open the site's reports to them (they go in the site's crew, TC.1).
--
-- What the weekly table and the reminders do with them needs the type each report is saved with, so it is
-- in 20261202080000_safety_store_reports, after the column exists. Here: the role list, assigning, the
-- admin's list, and who counts as the resident assigned on the schedule (`assigned_residents`): everyone
-- it counted before, never an SST or a storekeeper assigned there.
--
-- Functions only: the replaced ones keep their signature and their answer for everyone who had one; the new
-- one is a computed column nobody reads yet. No table, type or policy changes, so the code deployed before
-- it keeps working. Run it in its own transaction (`begin; <this file>; commit;`), after the O&M migrations
-- (it replaces `has_app_role`, which 20261202000000 creates); its first statement sets `lock_timeout` for it.
-- (Run outside a transaction, as the local test does, that statement only warns.) It locks nothing but the
-- functions.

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

-- ─── The resident assigned, on the schedule ──────────────────────────────────
-- How many people the schedule counts as the resident assigned today to the project: every assignment in
-- force, as it counted before the new roles (a resident, a regional leader or an admin holding it, and a row
-- whose person has no role any more), except the SST and the storekeeper — they report too, but they are not
-- the resident the schedule asks for, so a works project with only them is still «sin residente asignado». A computed column (`/cronograma` selects it with the
-- projects). Definer rights because who has which role lives in auth.users; it answers only for a project the
-- caller reads (the projects policy, asked by the project's id: the row handed in is never trusted), and null
-- for any other. Served by the partial index on assignments in force.
create function public.assigned_residents(p public.projects) returns integer
language sql stable
security definer
set search_path = ''
as $$
  select case
    when public.is_supervisor()
      or public.leads_project(p.id)
      or public.is_project_member(p.id)
      or public.can_report_in(p.id)
    then (
      select count(*)::integer
      from public.project_assignments a
      join auth.users u on u.id = a.user_id
      where a.project_id = p.id
        and a.ended_at is null
        and coalesce(u.raw_app_meta_data ->> 'role', '') not in ('sst', 'almacenista')
    )
  end
$$;

revoke execute on function public.assigned_residents(public.projects) from public, anon;
grant execute on function public.assigned_residents(public.projects) to authenticated;
