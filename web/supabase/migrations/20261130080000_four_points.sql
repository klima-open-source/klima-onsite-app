-- Every report covers the same four points, and the review only marks them.
--
-- What the report used to hold about the weather, the safety talk, tomorrow's
-- plan and a contractor's failures is no longer asked, and no longer read from
-- what the resident says. The columns stay (old reports keep their data, and
-- the code running before the deploy still reads them); the extraction simply
-- stops writing them. What is new is the list of achievements: the second half
-- of "problemas y logros".
--
-- Only adds and replaces: `apply_report_extraction` keeps its signature, and
-- the payload the previous server sends — with no `achievements` — still saves.

-- ─── Achievements ────────────────────────────────────────────────────────────
-- Whether every text of a list fits: a check cannot look inside an array on its own.
create function public.texts_fit(p_texts text[], p_max integer) returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(bool_and(char_length(t) <= p_max), true) from unnest(p_texts) as t
$$;

revoke execute on function public.texts_fit(text[], integer) from public, anon;
grant execute on function public.texts_fit(text[], integer) to authenticated;

alter table public.reports
  add column achievements text[] not null default '{}',
  add constraint reports_achievements_size check (
    cardinality(achievements) <= 30 and public.texts_fit(achievements, 200)
  );

-- ─── What an extraction saves ────────────────────────────────────────────────
-- Replaces whatever an earlier review of the report saved: each review hears
-- everything captured so far, so its answer is the whole report. Left alone when
-- the payload lacks them: `weather`, `safety_topic`, `tomorrow_plan` and
-- `contractor_issues`, which the new server no longer sends.
--
-- `p_extraction` has the camelCase keys `submit_report` takes for the same
-- data, plus `absences`, `overtime` and `achievements`.
create or replace function public.apply_report_extraction(p_report_id uuid, p_extraction jsonb, p_review_ms integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
begin
  v_project_id := public.lock_recent_report_of_author(p_report_id);
  -- Past its first two days, with nothing new since the last review, what was
  -- saved stands (see extraction_is_open).
  if not public.extraction_is_open(p_report_id) then
    return;
  end if;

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

  -- Open blockers of the report's own project only. Nothing here reopens one:
  -- a closing that a later review no longer mentions stays done.
  update public.blockers
  set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), closed_report_id = p_report_id
  where project_id = v_project_id
    and status = 'abierto'
    and id in (
      select value::uuid
      from jsonb_array_elements_text(coalesce(p_extraction -> 'closedBlockerIds', '[]'::jsonb))
    );
end;
$$;

revoke execute on function public.apply_report_extraction(uuid, jsonb, integer) from public, anon;
grant execute on function public.apply_report_extraction(uuid, jsonb, integer) to authenticated;
