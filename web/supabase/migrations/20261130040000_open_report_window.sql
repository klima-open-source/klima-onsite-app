-- A report stays open for 15 days — the window submit_report already allows.
-- A voice note recorded on a weak signal on Saturday was refused on Monday
-- (the old window was one day) and stayed stranded on the phone. Photos, voice
-- notes and their review now follow the report for as long as it is open.
-- Activities still go in only with the report itself, so they keep the old rule.
--
-- What a review saves is not open for as long: past the report's first two
-- days, it changes only while the report has no extraction yet or something
-- arrived since the last one — a file, or a change to what was typed. Without
-- that, the author could rewrite a published day's overtime, attendance and
-- blockers for 15 days by calling the function directly.

create function public.is_open_report_of_author(p_report_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.id = p_report_id
      and r.author_id = auth.uid()
      and r.created_at > public.report_clock() - interval '15 days'
  )
$$;

drop policy report_media_insert on public.report_media;
create policy report_media_insert on public.report_media for insert to authenticated
  with check (
    public.is_open_report_of_author(report_id)
    -- The file must sit in this report's own folder.
    and storage_path like (
      select r.project_id::text || '/' || r.id::text || '/%'
      from public.reports r where r.id = report_id
    )
  );

-- What a file row may carry from the API: what the server sends, and nothing
-- else. Its transcript and its post to Discord are written by their own
-- functions, and its time of arrival by the database — the review's window
-- below is measured against it. A stored file is a record: no update, no delete.
revoke insert, update, delete, truncate on public.report_media from authenticated, anon;
grant insert (id, report_id, kind, storage_path, mime, latitude, longitude, accuracy_m)
  on public.report_media to authenticated;

create or replace function public.lock_recent_report_of_author(p_report_id uuid) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_project_id uuid;
begin
  if not public.is_open_report_of_author(p_report_id) then
    raise exception 'Solo quien escribió el reporte puede cambiarlo, y solo durante 15 días.'
      using errcode = '42501';
  end if;

  select r.project_id into v_project_id
  from public.reports r
  where r.id = p_report_id
  for update;

  return v_project_id;
end;
$$;

-- ─── How long a review may change what an earlier one saved ──────────────────

-- When what the resident typed last changed: a review after it has something new to read.
alter table public.reports add column resident_text_at timestamptz;

-- Whether a review may still replace the report's extraction: freely during the
-- first two days after the report reached the server (`created_at` is its
-- arrival, so a phone that was offline loses none of them); after that only
-- while it has none yet, or something arrived since the last one. A file's
-- arrival time is the database's (the API cannot set it), and so is the text's.
--
-- Past that point a review is not refused: the phone asks again whenever an
-- answer was lost, and a refusal would set the report aside unpublished. What
-- was saved simply stands. Called only after lock_recent_report_of_author,
-- which has already checked the author and the 15 days.
create function public.extraction_is_open(p_report_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.id = p_report_id
      and (
        r.extracted_at is null
        or r.created_at > public.report_clock() - interval '2 days'
        or r.resident_text_at > r.extracted_at
        or exists (
          select 1 from public.report_media m
          where m.report_id = r.id and m.created_at > r.extracted_at
        )
      )
  )
$$;

revoke execute on function public.extraction_is_open(uuid) from public, anon, authenticated;

-- What the resident typed. Accepted while the report is open, like a file: it is
-- what they said, not what a review made of it. A change is dated, so the
-- review that follows may read it.
create or replace function public.save_resident_text(p_report_id uuid, p_text text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_recent_report_of_author(p_report_id);

  update public.reports
  set
    resident_text = nullif(trim(p_text), ''),
    resident_text_at = case
      when resident_text is distinct from nullif(trim(p_text), '') then now()
      else resident_text_at
    end
  where id = p_report_id;
end;
$$;

revoke execute on function public.save_resident_text(uuid, text) from public, anon;
grant execute on function public.save_resident_text(uuid, text) to authenticated;

-- As before, once extraction_is_open says a review may still change it.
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
  if not public.extraction_is_open(p_report_id) then
    return;
  end if;

  update public.reports
  set
    weather = (p_extraction ->> 'weather')::public.weather,
    safety_topic = p_extraction ->> 'safetyTopic',
    notes = p_extraction ->> 'notes',
    tomorrow_plan = coalesce(
      (select array_agg(item order by ord)
       from jsonb_array_elements_text(p_extraction -> 'tomorrowPlan') with ordinality as t (item, ord)),
      '{}'
    ),
    crew = coalesce(p_extraction -> 'crew', '[]'::jsonb),
    absences = coalesce(p_extraction -> 'absences', '[]'::jsonb),
    contractor_issues = coalesce(p_extraction -> 'contractorIssues', '[]'::jsonb),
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

-- A review that could not finish, counted only where a review could have changed something.
create or replace function public.record_review_failure(p_report_id uuid, p_review_ms integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_recent_report_of_author(p_report_id);
  if not public.extraction_is_open(p_report_id) then
    return;
  end if;

  update public.reports
  set review_count = review_count + 1, last_review_ms = p_review_ms, extraction_failed = true
  where id = p_report_id;
end;
$$;

revoke execute on function public.record_review_failure(uuid, integer) from public, anon;
grant execute on function public.record_review_failure(uuid, integer) to authenticated;
