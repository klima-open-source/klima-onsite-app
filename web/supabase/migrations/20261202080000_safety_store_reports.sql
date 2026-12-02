-- The safety report and the store's: the same voice report, with each role's own points (§3.9.3, TS.2).
--
-- A report now says whose it is: the site's (`obra`, a resident's, a regional leader's or an admin's), the
-- SST's (`sst`) or the storekeeper's (`almacen`). The database stamps it from the role of whoever sends it,
-- on every insert and whatever the phone says, and never refuses a report for it. Everything that counted
-- the site's reports reads that stored type, never the author's role today: the board counts only the
-- site's reports in its moments, the weekly table counts only site reports, and a reminder is about the
-- type of report one's role owes. An SST's pending item is not one of the blockers that stop the work: the
-- board lists it apart, until it is closed.
--
-- What an SST's review takes from what she said, besides what a review already saves:
--   * the talk: `safety_topic` (already there) and `talk_attendees` (new);
--   * protection, permits and hazards: `report_safety_observations` (new), one row per thing seen;
--   * pending items: blockers of reason `seguridad_trabajo` (20261202070000), with who and for when;
--   * incidents go in the notes, starting with «Seguridad:», as a resident's do, until the report's
--     safety events arrive (TR.3).
-- A storekeeper's review uses what there is: what runs low, what is expected and what moved without
-- being logged go in its notes, each with its marker, and what does not add up is a blocker of reason
-- `seguridad` (public order). Its supplies wait for TR.3's `report_supplies`.
--
-- Each type opens and closes only its own blockers, on every path (`submit_report` and
-- `apply_report_extraction` alike): a trigger on `blockers` refuses a mismatch, never reassigns it.
--
-- DEPENDS ON 20261202070000_safety_work_reason, committed before this one runs (a new enum value cannot
-- be used in the transaction that adds it). 20261202090000 validates the attendees' range afterwards.
--
-- Additive: new types, two columns, a new table, two triggers, and functions replaced with the same
-- signature and the same answer for what there was (`project_day_board` gains a column at the end, so it
-- is dropped and created again in this same transaction). The code deployed before it keeps working: it
-- never sends the new keys, and reads none of the new ones. Run it in its own transaction
-- (`begin; <this file>; commit;`), off-peak; its first statement sets `lock_timeout` for it. The locks, held
-- until the commit:
--   * `reports`, ACCESS EXCLUSIVE, catalog only: the type with a constant default and the attendees without
--     a default are not written into any row, and their range goes in NOT VALID (no scan here; 090000
--     validates it under SHARE UPDATE EXCLUSIVE, with reads and writes going on). Then SHARE ROW EXCLUSIVE
--     for its trigger and for the new table's foreign key.
--   * `blockers`, SHARE ROW EXCLUSIVE for its trigger (reads go on; writes wait for the moment).
-- (Run outside a transaction, as the local test does, the `lock_timeout` statement only warns.)

set local lock_timeout = '3s';

-- ─── Types ───────────────────────────────────────────────────────────────────

create type public.report_type as enum ('obra', 'sst', 'almacen');
create type public.safety_observation_kind as enum (
  'condicion_insegura', 'acto_inseguro', 'epp_faltante', 'permiso_faltante'
);

-- ─── Whose report it is ──────────────────────────────────────────────────────
-- Every report there was before is the site's; the code deployed before this sends no type, and needs none.
alter table public.reports
  add column report_type public.report_type not null default 'obra',
  add column talk_attendees smallint,
  add constraint reports_talk_attendees_range check (talk_attendees between 1 and 500) not valid;

-- The type of report a role sends. The one place the mapping is written (`reportTypeOf` in
-- `features/reports/checklist.ts` follows it, and a test holds the two together).
create function public.report_type_of_role(p_role text) returns public.report_type
language sql immutable
set search_path = ''
as $$
  select case p_role
    when 'sst' then 'sst'
    when 'almacenista' then 'almacen'
    else 'obra'
  end::public.report_type
$$;

revoke execute on function public.report_type_of_role(text) from public, anon, authenticated;

-- The type follows the role of whoever sends it, never the payload.
create function public.stamp_report_type() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.report_type := public.report_type_of_role(public.jwt_role());
  return new;
end;
$$;

revoke execute on function public.stamp_report_type() from public, anon, authenticated;

create trigger reports_stamp_type
  before insert on public.reports
  for each row execute function public.stamp_report_type();

-- ─── What an SST saw ─────────────────────────────────────────────────────────
-- Protection, permits and hazards, one row per thing seen, in the order said. Read like the report it
-- belongs to (its policy is the report's, through the subquery); written only by
-- `apply_report_extraction`, which replaces them as a whole. No insert, update or delete policy and no
-- grant to fall back on: select is the only operation a session has, and anon not even that.
create table public.report_safety_observations (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  position integer not null,
  kind public.safety_observation_kind not null,
  description text not null check (char_length(description) between 1 and 300),
  area text check (char_length(area) between 1 and 80),
  -- Also the index of the foreign key and of the policy's lookup.
  unique (report_id, position)
);

alter table public.report_safety_observations enable row level security;
create policy report_safety_observations_select on public.report_safety_observations for select to authenticated
  using (exists (select 1 from public.reports r where r.id = report_id));
revoke all on public.report_safety_observations from anon;
revoke insert, update, delete, truncate, references, trigger on public.report_safety_observations from authenticated;

-- ─── Each type, its own blockers ─────────────────────────────────────────────
-- Which reasons a report of each type opens and closes: a site report any but the SST's; an SST's only its
-- pending items of safety; a store report opens only what does not add up (public order) and closes none.
-- `reasonsOpenedBy` and `reasonsClosedBy` in `features/reports/checklist.ts` keep the same table, and the
-- access checks hold both to it.
create function public.report_may_open(p_type public.report_type, p_reason public.variance_reason)
returns boolean
language sql immutable
set search_path = ''
as $$
  select case p_type
    when 'sst' then p_reason = 'seguridad_trabajo'
    when 'almacen' then p_reason = 'seguridad'
    else p_reason <> 'seguridad_trabajo'
  end
$$;

create function public.report_may_close(p_type public.report_type, p_reason public.variance_reason)
returns boolean
language sql immutable
set search_path = ''
as $$
  select case p_type
    when 'sst' then p_reason = 'seguridad_trabajo'
    when 'almacen' then false
    else p_reason <> 'seguridad_trabajo'
  end
$$;

-- Asked only by the blockers' trigger, which runs with its owner's rights.
revoke execute on function public.report_may_open(public.report_type, public.variance_reason)
  from public, anon, authenticated;
revoke execute on function public.report_may_close(public.report_type, public.variance_reason)
  from public, anon, authenticated;

-- Every blocker a report opens, and every closing by a report, whatever function writes it: the opening
-- (or closing) report's type must answer for the blocker's reason. A mismatch refuses the whole statement
-- (and so the report or the review that carried it); nothing is ever recategorised to fit. Both refusals are
-- an invalid value (22023, a bad request through the API), never a missing permission: the phone sets a bad
-- request aside, while a refused permission would keep it waiting for access. The app never gets here: the
-- endpoint leaves out what a type may not touch, and a review is shown only what it may close. Definer rights
-- so the report's type is read whoever writes; a blocker with no report to it (none of the app's paths) is
-- not this rule's.
create function public.check_blocker_report_type() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.report_type;
begin
  if tg_op = 'INSERT' then
    if new.opened_report_id is not null then
      select r.report_type into v_type from public.reports r where r.id = new.opened_report_id;
      if not public.report_may_open(v_type, new.category) then
        raise exception 'Este reporte no abre bloqueos de ese tipo.' using errcode = '22023';
      end if;
    end if;
  elsif new.status = 'cerrado' and old.status = 'abierto' and new.closed_report_id is not null then
    select r.report_type into v_type from public.reports r where r.id = new.closed_report_id;
    if not public.report_may_close(v_type, new.category) then
      raise exception 'Este reporte no cierra ese bloqueo.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.check_blocker_report_type() from public, anon, authenticated;

create trigger blockers_report_type_rule
  before insert or update of status on public.blockers
  for each row execute function public.check_blocker_report_type();

-- ─── What an extraction saves ────────────────────────────────────────────────
-- As before (20261130080000), plus, on an SST's report and only there: the talk's attendees and the
-- observations, each written when the payload carries it — a payload without them (the previous server's,
-- or a site report's) leaves them alone. Which blockers it may open and close is the blockers' trigger's
-- rule: a review that names one its type does not answer for is refused whole.
create or replace function public.apply_report_extraction(p_report_id uuid, p_extraction jsonb, p_review_ms integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_type public.report_type;
begin
  v_project_id := public.lock_recent_report_of_author(p_report_id);
  -- Past its first two days, with nothing new since the last review, what was
  -- saved stands (see extraction_is_open).
  if not public.extraction_is_open(p_report_id) then
    return;
  end if;

  select r.report_type into v_type from public.reports r where r.id = p_report_id;

  update public.reports
  set
    -- Written only when the payload carries them: the new server never sends
    -- these four, the previous one still does until it is replaced.
    weather = case when p_extraction ? 'weather' then (p_extraction ->> 'weather')::public.weather else weather end,
    safety_topic = case when p_extraction ? 'safetyTopic' then p_extraction ->> 'safetyTopic' else safety_topic end,
    tomorrow_plan = case when p_extraction ? 'tomorrowPlan' then coalesce(
      (select array_agg(item order by ord)
       from jsonb_array_elements_text(p_extraction -> 'tomorrowPlan') with ordinality as t (item, ord)),
      '{}'
    ) else tomorrow_plan end,
    contractor_issues = case when p_extraction ? 'contractorIssues'
      then coalesce(p_extraction -> 'contractorIssues', '[]'::jsonb) else contractor_issues end,
    talk_attendees = case when v_type = 'sst' and p_extraction ? 'talkAttendees'
      then (p_extraction ->> 'talkAttendees')::smallint else talk_attendees end,
    notes = p_extraction ->> 'notes',
    achievements = coalesce(
      (select array_agg(item order by ord)
       from jsonb_array_elements_text(p_extraction -> 'achievements') with ordinality as t (item, ord)),
      '{}'
    ),
    crew = coalesce(p_extraction -> 'crew', '[]'::jsonb),
    absences = coalesce(p_extraction -> 'absences', '[]'::jsonb),
    overtime = coalesce(p_extraction -> 'overtime', '[]'::jsonb),
    extracted_at = now(),
    review_count = review_count + 1,
    last_review_ms = p_review_ms,
    extraction_failed = false
  where id = p_report_id;

  delete from public.report_activities where report_id = p_report_id;

  insert into public.report_activities (
    report_id, position, description, company, status, planned, progress_pct, variance_reason, edt
  )
  select
    p_report_id,
    ord,
    item ->> 'description',
    coalesce(item ->> 'company', ''),
    (item ->> 'status')::public.activity_status,
    (item ->> 'planned')::boolean,
    (item ->> 'progressPct')::smallint,
    (item ->> 'varianceReason')::public.variance_reason,
    nullif(item ->> 'edt', '')
  from jsonb_array_elements(coalesce(p_extraction -> 'activities', '[]'::jsonb))
    with ordinality as t (item, ord);

  -- The blockers an earlier review of this report opened, unless someone has
  -- closed them meanwhile. Only the author's own: a blocker someone else
  -- pinned on this report is not the review's to remove.
  delete from public.blockers
  where opened_report_id = p_report_id
    and opened_by = auth.uid()
    and status = 'abierto';

  insert into public.blockers (
    id, project_id, description, category, owner, due_date, opened_by, opened_report_id
  )
  select
    (item ->> 'id')::uuid,
    v_project_id,
    item ->> 'description',
    (item ->> 'category')::public.variance_reason,
    nullif(item ->> 'owner', ''),
    (item ->> 'dueDate')::date,
    auth.uid(),
    p_report_id
  from jsonb_array_elements(coalesce(p_extraction -> 'newBlockers', '[]'::jsonb)) as t (item)
  on conflict (id) do nothing;

  -- Open blockers of the report's own project only (the trigger refuses one its
  -- type does not answer for). Nothing here reopens one: a closing that a later
  -- review no longer mentions stays done.
  update public.blockers
  set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), closed_report_id = p_report_id
  where project_id = v_project_id
    and status = 'abierto'
    and id in (
      select value::uuid
      from jsonb_array_elements_text(coalesce(p_extraction -> 'closedBlockerIds', '[]'::jsonb))
    );

  -- What an SST saw, replaced as a whole: each review hears the whole report.
  if v_type = 'sst' and p_extraction ? 'safetyObservations' then
    delete from public.report_safety_observations where report_id = p_report_id;

    insert into public.report_safety_observations (report_id, position, kind, description, area)
    select
      p_report_id,
      ord,
      (item ->> 'kind')::public.safety_observation_kind,
      item ->> 'description',
      nullif(item ->> 'area', '')
    from jsonb_array_elements(coalesce(p_extraction -> 'safetyObservations', '[]'::jsonb))
      with ordinality as t (item, ord);
  end if;
end;
$$;

revoke execute on function public.apply_report_extraction(uuid, jsonb, integer) from public, anon;
grant execute on function public.apply_report_extraction(uuid, jsonb, integer) to authenticated;

-- ─── The day of a terrain ────────────────────────────────────────────────────
-- Same signature and the same keys as 20261201000000; each report gains its type and what an SST's holds
-- (the talk, its attendees, the observations), and each problem who answers for it and for when. Who may
-- read it is unchanged.
create or replace function public.project_day_reports(p_project_id uuid, p_date date) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_whole boolean;
begin
  v_whole := public.is_supervisor()
    or public.is_project_member(p_project_id)
    or exists (
      select 1 from public.reports r
      where r.project_id in (select public.site_projects(p_project_id))
        and r.report_date = p_date
        and r.author_id = auth.uid()
        and public.can_report_in(r.project_id)
    );

  if not (v_whole or public.leads_project(p_project_id)) then
    raise exception 'No puedes leer el día de esta obra.' using errcode = '42501';
  end if;

  return (
    with site as (
      select q.id, q.code, q.name, q.discord_thread_id
      from public.projects q
      where q.id in (select public.site_projects(p_project_id))
        and (v_whole or public.leads_project(q.id))
    )
    select jsonb_build_object(
      'code', p.code,
      'name', p.name,
      'message_id', (
        select m.discord_message_id from public.project_day_messages m
        where m.project_id = p.id and m.report_date = p_date
      ),
      'site', (
        select jsonb_agg(
          jsonb_build_object(
            'project_id', s.id,
            'code', s.code,
            'name', s.name,
            'discord_thread_id', s.discord_thread_id,
            'message_id', (
              select m.discord_message_id from public.project_day_messages m
              where m.project_id = s.id and m.report_date = p_date
            )
          ) order by s.code)
        from site s
      ),
      'reports', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', r.id,
            'report_type', r.report_type,
            'author_name', r.author_name,
            'moment', r.moment,
            'captured_at', r.captured_at,
            'site_status', r.site_status,
            'site_distance_m', r.site_distance_m,
            'extracted_at', r.extracted_at,
            'resident_text', r.resident_text,
            'notes', r.notes,
            'crew', r.crew,
            'absences', r.absences,
            'overtime', r.overtime,
            'achievements', to_jsonb(r.achievements),
            'safety_topic', r.safety_topic,
            'talk_attendees', r.talk_attendees,
            'safety_observations', coalesce((
              select jsonb_agg(
                jsonb_build_object('kind', o.kind, 'description', o.description, 'area', o.area)
                order by o.position)
              from public.report_safety_observations o
              where o.report_id = r.id
            ), '[]'::jsonb),
            'activities', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'description', a.description,
                  'status', a.status,
                  'progress_pct', a.progress_pct,
                  'variance_reason', a.variance_reason
                ) order by a.position)
              from public.report_activities a
              where a.report_id = r.id
            ), '[]'::jsonb),
            -- What the report raised, whether or not it was solved since.
            'problems', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'description', b.description,
                  'category', b.category,
                  'owner', b.owner,
                  'due_date', b.due_date
                ) order by b.created_at, b.id)
              from public.blockers b
              where b.opened_report_id = r.id
            ), '[]'::jsonb),
            -- What its voice notes say, for a report no review has read.
            'transcripts', coalesce((
              select jsonb_agg(m.transcript order by m.created_at, m.id)
              from public.report_media m
              where m.report_id = r.id and m.kind = 'audio' and m.transcript <> ''
            ), '[]'::jsonb),
            'voice_notes', (
              select count(*) from public.report_media m where m.report_id = r.id and m.kind = 'audio'
            )
          ) order by r.captured_at, r.id)
        from public.reports r
        where r.project_id in (select s.id from site s) and r.report_date = p_date
      ), '[]'::jsonb)
    )
    from public.projects p
    where p.id = p_project_id
  );
end;
$$;

-- ─── The board, by terrain ───────────────────────────────────────────────────
-- Same signature and rows as 20261201000000, and one column more at the end. Its moments count the site's
-- reports only — an SST's or a storekeeper's in the same moment neither fills it nor becomes its last
-- report — and the open blockers it lists are what stops the work: an SST's pending item of safety is not
-- one of them. Those go in `safety_pendings` (the terrain's open ones, up to three, the oldest first), so
-- an open «señalizar la zanja» stays in front of the office until it is closed, whatever day the board
-- shows. Who works there is still everyone assigned to the terrain. With the caller's rights, as before.
-- Dropped and created in this transaction (the rows change shape): no moment without it.
drop function public.project_day_board(date);
create function public.project_day_board(p_date date)
returns table (
  project_id uuid,
  code text,
  name text,
  region public.region,
  assignees text[],
  moment public.report_moment,
  reports integer,
  last_at timestamptz,
  last_by text,
  last_site_status public.site_status,
  open_blockers text[],
  site_group uuid,
  site_codes text[],
  safety_pendings text[]
)
language sql
stable
set search_path = ''
as $$
  with shown as (
    select
      p.id,
      p.code,
      p.name,
      p.region,
      p.site_group,
      -- The terrain, as one value: every member gives the same one.
      coalesce((select array_agg(s order by s) from public.site_projects(p.id) s), array[p.id]) as site
    from public.projects p
    where p.active
      and (
        public.is_supervisor()
        or public.is_project_member(p.id)
        or public.leads_region(p.region)
      )
  ),
  terrains as (
    select
      (array_agg(x.id order by x.code))[1] as lead,
      array_agg(x.id) as ids,
      array_agg(x.code order by x.code) as codes
    from shown x
    group by x.site
  )
  select
    l.id,
    l.code,
    l.name,
    l.region,
    coalesce((
      select array_agg(a.user_name order by a.user_name)
      from public.project_assignments a
      where a.project_id = any (t.ids) and a.ended_at is null
    ), '{}'),
    m.moment,
    coalesce(m.reports, 0),
    m.last_at,
    m.last_by,
    m.last_site_status,
    coalesce((
      select array_agg(b.description order by b.created_at, b.id)
      from (
        select x.description, x.created_at, x.id
        from public.blockers x
        where x.project_id = any (t.ids) and x.status = 'abierto' and x.category <> 'seguridad_trabajo'
        order by x.created_at, x.id
        limit 3
      ) b
    ), '{}'),
    l.site_group,
    t.codes,
    coalesce((
      select array_agg(b.description order by b.created_at, b.id)
      from (
        select x.description, x.created_at, x.id
        from public.blockers x
        where x.project_id = any (t.ids) and x.status = 'abierto' and x.category = 'seguridad_trabajo'
        order by x.created_at, x.id
        limit 3
      ) b
    ), '{}')
  from terrains t
  join shown l on l.id = t.lead
  left join lateral (
    select
      r.moment,
      count(*)::integer as reports,
      (array_agg(r.captured_at order by r.captured_at desc, r.id desc))[1] as last_at,
      (array_agg(r.author_name order by r.captured_at desc, r.id desc))[1] as last_by,
      (array_agg(r.site_status order by r.captured_at desc, r.id desc))[1] as last_site_status
    from public.reports r
    where r.project_id = any (t.ids) and r.report_date = p_date and r.report_type = 'obra'
    group by r.moment
  ) m on true
  order by l.code, m.moment
$$;

revoke execute on function public.project_day_board(date) from public, anon;
grant execute on function public.project_day_board(date) to authenticated;

-- ─── The weekly table ────────────────────────────────────────────────────────
-- As before (20261130120000): the people in it are the residents, regional leaders and admins with a
-- project today. What changes: only their site reports count — by the type each report was saved with, so
-- an SST's report of someone who is a resident now counts for nothing — and the SST and the storekeepers
-- may read it too (they hold `ranking:read`). Neither of them is ever a row of it.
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
      and r.report_type = 'obra'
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
-- Who to remind of the report of `p_moment` on `p_date`, each role at its own moments, of the type of
-- report the role sends (`report_type_of_role`): what counts as sent is a report saved with that type,
-- never one of another type — someone whose role changed is reminded of what her role owes now.
--   residente, lider_regional, admin   the three, as before: whoever sent no site report of that moment;
--   sst                                the morning and the afternoon: whoever sent no safety report of it;
--   almacenista                        the afternoon only: whoever sent no store report from 11:00 (midday or
--                                      afternoon), the window of the one report a day — one of the morning is
--                                      not it.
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
  cross join lateral (
    select u.raw_app_meta_data ->> 'role' as role,
      public.report_type_of_role(u.raw_app_meta_data ->> 'role') as owes
  ) who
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
        and r.report_type = who.owes
        and (r.moment = p_moment or (who.owes = 'almacen' and r.moment = 'mediodia'))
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
