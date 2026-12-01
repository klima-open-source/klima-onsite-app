-- Roles, regions and one project per person.
--
-- Until now a resident could be a member of several projects and picked one on
-- the phone. From here on each person has one project, given by an admin (or
-- chosen once by the resident, among the projects she had before), and every
-- change is kept: who assigned it, when, and when it ended.
--
-- Two roles join the three there were: `lider_regional`, who reads the projects
-- of her regions, and `calidad`, who reads everything like a coordinator.
--
-- This migration only adds, or replaces objects keeping their signature: the
-- app deployed before it keeps working. `project_members` stays, for what still
-- reads it (board, ranking, reminders, notices' audience), and from here on it
-- is kept by a trigger as a copy of the assignment in force: nobody writes it.

-- ─── Regions ─────────────────────────────────────────────────────────────────

create type public.region as enum ('cesar_guajira', 'santander', 'sabana_costa');

-- Null until an admin sets it: such a project is read only by whoever reads all.
alter table public.projects add column region public.region;
create index projects_region_idx on public.projects (region);

-- Which regions each regional leader follows. Written only by set_region_leader.
create table public.region_leaders (
  user_id uuid not null references auth.users (id) on delete cascade,
  region public.region not null,
  assigned_by uuid not null references auth.users (id),
  assigned_at timestamptz not null default now(),
  primary key (user_id, region)
);

create index region_leaders_assigned_by_idx on public.region_leaders (assigned_by);

alter table public.region_leaders enable row level security;

create policy region_leaders_select on public.region_leaders for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor());

revoke all on public.region_leaders from anon;
revoke insert, update, delete, truncate on public.region_leaders from authenticated;

-- ─── One project per person, with its history ────────────────────────────────

create table public.project_assignments (
  id uuid primary key default gen_random_uuid(),
  -- The history outlives the account: one with assignments cannot be deleted,
  -- only suspended (like one with reports, whose author_id does the same).
  user_id uuid not null references auth.users (id) on delete restrict,
  -- What the person was called when assigned: the history reads the same later.
  user_name text not null check (char_length(user_name) between 1 and 120),
  project_id uuid not null references public.projects (id),
  -- Null only in the rows carried over from project_members.
  assigned_by uuid references auth.users (id),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  -- An assignment ends after it starts, and only an ended one says who ended it.
  constraint project_assignments_ends_after_start check (ended_at is null or ended_at >= assigned_at),
  constraint project_assignments_ended_by_ended check (ended_by is null or ended_at is not null)
);

-- The rule itself: at most one assignment in force per person.
create unique index project_assignments_one_active_idx
  on public.project_assignments (user_id) where ended_at is null;
create index project_assignments_project_active_idx
  on public.project_assignments (project_id) where ended_at is null;
-- Who worked on a project in a given month; also serves the foreign key.
create index project_assignments_project_assigned_idx
  on public.project_assignments (project_id, assigned_at);
create index project_assignments_user_ended_idx
  on public.project_assignments (user_id, ended_at);
create index project_assignments_assigned_by_idx on public.project_assignments (assigned_by);
create index project_assignments_ended_by_idx on public.project_assignments (ended_by);

alter table public.project_assignments enable row level security;

-- ─── Who is asking ───────────────────────────────────────────────────────────

-- Reads every project: admins, coordinators and quality engineers.
create or replace function public.is_supervisor() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in ('admin', 'coordinador', 'calidad')
$$;

-- The caller's project today.
create or replace function public.is_project_member(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.project_assignments a
    where a.project_id = p_project_id and a.user_id = auth.uid() and a.ended_at is null
  )
$$;

-- May still send reports there: the caller's project today, or one left less
-- than 15 days ago — as long as a report recorded for it can still arrive
-- (the window of submit_report, and of the phone's own outbox).
create function public.can_report_in(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.project_assignments a
    where a.project_id = p_project_id
      and a.user_id = auth.uid()
      and (a.ended_at is null or a.ended_at > public.report_clock() - interval '15 days')
  )
$$;

-- The role and the row, both: an account that stops being a regional leader
-- stops reading its regions at once, whatever rows are left.
create function public.leads_region(p_region public.region) returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() = 'lider_regional' and exists (
    select 1 from public.region_leaders l
    where l.user_id = auth.uid() and l.region = p_region
  )
$$;

-- The same question asked from a report, a blocker or a file, which only know
-- their project. Definer rights because it reads the project's region without
-- going through the projects policy — which itself asks about assignments, and
-- their policy asks this.
create function public.leads_project(p_project_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select public.jwt_role() = 'lider_regional' and exists (
    select 1
    from public.projects p
    join public.region_leaders l on l.region = p.region
    where p.id = p_project_id and l.user_id = auth.uid()
  )
$$;

revoke execute on function public.leads_project(uuid) from public, anon;
grant execute on function public.leads_project(uuid) to authenticated;

-- ─── Reading assignments ─────────────────────────────────────────────────────
-- One's own, every one for whoever reads all, and a region's for its leader.
-- No write policy and no write grant: the functions below are the only way in.

create policy project_assignments_select on public.project_assignments for select to authenticated
  using (user_id = auth.uid() or public.is_supervisor() or public.leads_project(project_id));

revoke all on public.project_assignments from anon;
revoke insert, update, delete, truncate on public.project_assignments from authenticated;

-- ─── The table that was there before follows ─────────────────────────────────
-- The board, the ranking, the reminders and the notices' audience still read
-- project_members. Until each of them moves to project_assignments, this keeps
-- it equal to the assignment in force: one row per person with a project, none
-- for whoever has none. Dropped, with the table, by the drop_legacy migration
-- (20261130130000). Definer rights because an assignment is written by
-- functions on behalf of people who may not write memberships themselves.
create function public.sync_project_membership() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := coalesce(new.user_id, old.user_id);
begin
  delete from public.project_members m
  where m.user_id = v_user_id
    and not exists (
      select 1 from public.project_assignments a
      where a.user_id = v_user_id and a.project_id = m.project_id and a.ended_at is null
    );

  insert into public.project_members (project_id, user_id)
  select a.project_id, a.user_id
  from public.project_assignments a
  where a.user_id = v_user_id and a.ended_at is null
  on conflict do nothing;

  return null;
end;
$$;

revoke execute on function public.sync_project_membership() from public, anon, authenticated;

create trigger project_assignments_sync_membership
  after insert or update or delete on public.project_assignments
  for each row execute function public.sync_project_membership();

-- A regional leader's board counts the residents of her region.
alter policy project_members_select on public.project_members
  using (user_id = auth.uid() or public.is_supervisor() or public.leads_project(project_id));

-- ─── Who reaches what ────────────────────────────────────────────────────────
-- Altered in place rather than dropped and created: no instant without a policy.

alter policy projects_select on public.projects
  using (public.is_supervisor() or public.can_report_in(id) or public.leads_region(region));

-- The author keeps reading her own reports after she is moved to another
-- project: the phone still has to attach files to them and publish them.
alter policy reports_select on public.reports
  using (
    public.is_supervisor()
    or author_id = auth.uid()
    or public.is_project_member(project_id)
    or public.leads_project(project_id)
  );
alter policy reports_insert on public.reports
  with check (author_id = auth.uid() and public.can_report_in(project_id));

alter policy blockers_select on public.blockers
  using (
    public.is_supervisor()
    or public.is_project_member(project_id)
    or public.leads_project(project_id)
  );
alter policy blockers_insert on public.blockers
  with check (opened_by = auth.uid() and public.can_report_in(project_id));
alter policy blockers_update on public.blockers
  using (public.is_supervisor() or public.can_report_in(project_id))
  with check (public.is_supervisor() or public.can_report_in(project_id));

alter policy report_media_objects_select on storage.objects
  using (
    bucket_id = 'report-media'
    and (
      public.is_supervisor()
      or public.can_report_in(((storage.foldername(name))[1])::uuid)
      or public.leads_project(((storage.foldername(name))[1])::uuid)
    )
  );
alter policy report_media_objects_insert on storage.objects
  with check (
    bucket_id = 'report-media'
    and public.can_report_in(((storage.foldername(name))[1])::uuid)
  );

-- ─── Names ───────────────────────────────────────────────────────────────────
-- The name an admin set on the account, else the part of the email before the
-- @ — never the whole address. Called only from the definer functions below.
create function public.account_name(p_app_meta jsonb, p_email text) returns text
language sql immutable
set search_path = ''
as $$
  select left(
    coalesce(
      nullif(trim(p_app_meta ->> 'name'), ''),
      nullif(split_part(coalesce(p_email, ''), '@', 1), ''),
      'Sin nombre'
    ),
    120
  )
$$;

revoke execute on function public.account_name(jsonb, text) from public, anon, authenticated;

-- ─── What was there before ───────────────────────────────────────────────────
-- Whoever reports (resident, regional leader, admin) and had exactly one real
-- project — running and not a test one — keeps it. Whoever had several, or only
-- test ones, is left without one in force and chooses on first entry; the old
-- ones are kept as ended today, so what the phone still holds for them keeps
-- arriving for 15 days. Coordinators and quality engineers do not report, so
-- they get no project in force either. The trigger above then leaves
-- project_members with the assignments in force and nothing else.
insert into public.project_assignments (user_id, user_name, project_id, assigned_at, ended_at)
select
  m.user_id,
  public.account_name(u.raw_app_meta_data, u.email),
  m.project_id,
  m.created_at,
  case
    when u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional', 'admin')
      and p.active and not p.is_test
      and count(*) filter (where p.active and not p.is_test) over (partition by m.user_id) = 1
    then null
    else now()
  end
from public.project_members m
join auth.users u on u.id = m.user_id
join public.projects p on p.id = m.project_id;

-- Memberships are written only by the trigger above, never by hand.
drop policy project_members_insert on public.project_members;
drop policy project_members_delete on public.project_members;

-- ─── Assigning ───────────────────────────────────────────────────────────────

-- Gives a person their project, ending the one they had; null only ends it.
-- The same project again changes nothing. Definer rights because the table
-- takes no writes; the first line is what keeps everyone but an admin out.
create function public.assign_project(p_user_id uuid, p_project_id uuid) returns void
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

  if v_role is null or v_role not in ('residente', 'lider_regional', 'admin') then
    raise exception 'Solo residentes, líderes regionales y administradores llevan obra.'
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

-- Whether the caller may still pick their own project: a resident with no
-- project in force whom nobody — not an admin, not themselves — has ever
-- assigned or left without one. Rows carried over from before (no `assigned_by`,
-- no `ended_by`) do not count: those people had several projects and choose now.
-- Called only from the definer functions below.
create function public.may_choose_project() returns boolean
language sql stable
set search_path = ''
as $$
  select auth.uid() is not null
    and public.jwt_role() = 'residente'
    and not exists (
      select 1 from public.project_assignments a
      where a.user_id = auth.uid()
        and (a.ended_at is null or a.assigned_by is not null or a.ended_by is not null)
    )
$$;

revoke execute on function public.may_choose_project() from public, anon, authenticated;

-- What «¿Cuál es tu obra?» offers: among the projects the caller had before —
-- the rows the data step above carried over, with no `assigned_by` and no
-- `ended_by` — those still running, not a test and with a Discord thread (one
-- without posts nowhere), by code. Only for someone who may still choose;
-- everyone else gets no rows, and so does whoever had none: an admin gives
-- them their project. Definer rights because a resident without a project
-- reads none.
create function public.choosable_projects()
returns table (id uuid, code text, name text)
language sql stable
security definer
set search_path = ''
as $$
  select p.id, p.code, p.name
  from public.projects p
  where p.active
    and not p.is_test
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

-- «¿Cuál es tu obra?»: a resident nobody has assigned picks their project, once,
-- from that list. From then on only an admin changes it — also after an admin
-- leaves them without one. One answer for every refusal: the phone shows it as
-- it is.
create function public.choose_my_project(p_project_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is not null then
    -- Two taps, or two phones, at once: the second waits and is then refused.
    perform pg_advisory_xact_lock(hashtextextended('project_assignments:' || v_user_id::text, 0));

    if exists (select 1 from public.choosable_projects() c where c.id = p_project_id) then
      insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
      values (v_user_id, left(public.author_display_name(), 120), p_project_id, v_user_id);
      return;
    end if;
  end if;

  raise exception 'Tu obra ya está asignada. Pide el cambio a un administrador.'
    using errcode = '42501';
end;
$$;

revoke execute on function public.choose_my_project(uuid) from public, anon;
grant execute on function public.choose_my_project(uuid) to authenticated;

-- The admin's list: everyone who can be given a project from that screen, with
-- the one they have and who assigned it. Whoever has none comes first.
-- Definer rights because who has which role lives in auth.users.
create function public.assignable_people(p_limit integer, p_offset integer)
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
  where u.raw_app_meta_data ->> 'role' in ('residente', 'lider_regional')
  order by (a.id is not null), public.account_name(u.raw_app_meta_data, u.email), u.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$$;

revoke execute on function public.assignable_people(integer, integer) from public, anon;
grant execute on function public.assignable_people(integer, integer) to authenticated;

-- Replaces the regions a regional leader follows; an empty list leaves none.
create function public.set_region_leader(p_user_id uuid, p_regions public.region[]) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador asigna regionales.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.raw_app_meta_data ->> 'role' = 'lider_regional'
  ) then
    raise exception 'Solo un líder regional lleva regionales.' using errcode = '22023';
  end if;

  delete from public.region_leaders where user_id = p_user_id;

  insert into public.region_leaders (user_id, region, assigned_by)
  select distinct p_user_id, r, auth.uid()
  from unnest(coalesce(p_regions, '{}')) as t (r)
  where r is not null;
end;
$$;

revoke execute on function public.set_region_leader(uuid, public.region[]) from public, anon;
grant execute on function public.set_region_leader(uuid, public.region[]) to authenticated;
