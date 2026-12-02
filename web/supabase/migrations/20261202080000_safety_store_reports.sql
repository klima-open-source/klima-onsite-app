-- The safety report and the store's: the same voice report, with each role's own points (§3.9.3, TS.2).
--
-- A report now says whose it is: the site's (`obra`, a resident's, a regional leader's or an admin's), the
-- SST's (`sst`) or the storekeeper's (`almacen`). The database stamps it from the role of whoever sends it,
-- on every insert and whatever the phone says, and never refuses a report for it. The type keeps what
-- already counted the site's reports meaning what it meant: the board counts only the site's reports in
-- its moments, and an SST's pending item is not one of the blockers that stop the work.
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
-- DEPENDS ON 20261202070000_safety_work_reason, committed before this one runs (a new enum value cannot
-- be used in the transaction that adds it).
--
-- Additive: new types, two columns with a constant default or none (no rewrite), a new table, a trigger,
-- and three functions replaced with the same signature and the same answer for what there was. The code
-- deployed before it keeps working: it never sends the new keys, and reads none of the new ones. Run it in
-- its own transaction (`begin; <this file>; commit;`); its first statement sets `lock_timeout` for it. It
-- takes ACCESS EXCLUSIVE on `reports` for the moment the columns are added and SHARE ROW EXCLUSIVE for the
-- trigger and the foreign key: reports wait, and the lock goes at the commit. (Run outside a transaction,
-- as the local test does, that statement only warns.)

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
  add column talk_attendees smallint constraint reports_talk_attendees_range check (talk_attendees between 1 and 500);

-- The type follows the role of whoever sends it, never the payload. The one place the mapping is written
-- (`reportTypeOf` in `features/reports/checklist.ts` follows it, and a test holds the two together).
create function public.stamp_report_type() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.report_type := case public.jwt_role()
    when 'sst' then 'sst'
    when 'almacenista' then 'almacen'
    else 'obra'
  end::public.report_type;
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

-- ─── What an extraction saves ────────────────────────────────────────────────
-- As before (20261130080000), plus, on an SST's report and only there: the talk's attendees and the
-- observations, each written when the payload carries it — a payload without them (the previous server's,
-- or a site report's) leaves them alone. A blocker is closed only by the type that answers for it: a site
-- report closes the site's, an SST's the pending items of safety, a store report none.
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

  -- Open blockers of the report's own project only, and only those its type
  -- answers for. Nothing here reopens one: a closing that a later review no
  -- longer mentions stays done.
  update public.blockers
  set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), closed_report_id = p_report_id
  where project_id = v_project_id
    and status = 'abierto'
    and case v_type
      when 'obra' then category <> 'seguridad_trabajo'
      when 'sst' then category = 'seguridad_trabajo'
      else false
    end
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
-- Same signature and rows as 20261201000000. Its moments count the site's reports only — an SST's or a
-- storekeeper's in the same moment neither fills it nor becomes its last report — and the open blockers
-- it lists are what stops the work: an SST's pending item of safety is not one of them. Who works there is
-- still everyone assigned to the terrain. With the caller's rights, as before.
create or replace function public.project_day_board(p_date date)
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
  site_codes text[]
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
    t.codes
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
