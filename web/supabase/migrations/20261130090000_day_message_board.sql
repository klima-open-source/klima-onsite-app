-- One Discord message per project and day, and the board by moments.
--
-- Until now each resident's day went to the project's thread in one message,
-- with the closing report. From here on every report publishes: the project
-- keeps one text message per day, edited as each report arrives, with the
-- report's files in messages of their own below it. This records which message
-- that is, so every resident's publish edits the same one.
--
-- The board stops asking "who closed" and shows each project's three moments.
--
-- Only adds: the code deployed before this migration keeps publishing and
-- reading the board as it did (`mark_report_published`, `project_board`).

-- ─── The day's message ───────────────────────────────────────────────────────

create table public.project_day_messages (
  project_id uuid not null references public.projects (id),
  report_date date not null,
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  updated_at timestamptz not null default now(),
  -- Leads with project_id: it also serves the foreign key and the policy.
  primary key (project_id, report_date)
);

alter table public.project_day_messages enable row level security;

-- Read like the project's reports (without the author's own exception: the row
-- belongs to the project's day, not to anyone's report). No write policy and
-- no write grant: record_day_message is the only way in.
create policy project_day_messages_select on public.project_day_messages for select to authenticated
  using (
    public.is_supervisor()
    or public.is_project_member(project_id)
    or public.leads_project(project_id)
  );

revoke all on public.project_day_messages from anon;
revoke insert, update, delete, truncate on public.project_day_messages from authenticated;

-- Records the message of the day of `p_report_id`'s project — taken from the
-- report, never from the caller — and returns the one that stayed. Two
-- residents posting at once both get the first one back, so the second edits it
-- and removes its own. `p_replace` is for a message Discord no longer has.
-- Definer rights because the table takes no writes; only the report's author,
-- while it is open (15 days), records anything.
create function public.record_day_message(p_report_id uuid, p_message_id text, p_replace boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_date date;
  v_stored text;
begin
  if not public.is_open_report_of_author(p_report_id) then
    raise exception 'Solo quien escribió el reporte publica su día, y solo durante 15 días.'
      using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'Ese no es un mensaje de Discord.' using errcode = '22023';
  end if;

  select r.project_id, r.report_date into v_project_id, v_date
  from public.reports r
  where r.id = p_report_id;

  if p_replace then
    insert into public.project_day_messages (project_id, report_date, discord_message_id)
    values (v_project_id, v_date, p_message_id)
    on conflict (project_id, report_date)
      do update set discord_message_id = excluded.discord_message_id, updated_at = now();
    return p_message_id;
  end if;

  insert into public.project_day_messages (project_id, report_date, discord_message_id)
  values (v_project_id, v_date, p_message_id)
  on conflict (project_id, report_date) do nothing
  returning discord_message_id into v_stored;

  if v_stored is null then
    -- Someone else's came first (the insert waited for it): theirs stays.
    select m.discord_message_id into v_stored
    from public.project_day_messages m
    where m.project_id = v_project_id and m.report_date = v_date;
  end if;

  return v_stored;
end;
$$;

revoke execute on function public.record_day_message(uuid, text, boolean) from public, anon;
grant execute on function public.record_day_message(uuid, text, boolean) to authenticated;

-- ─── What the day's message says ─────────────────────────────────────────────
-- A project's day as the message is written from it: every report of the day,
-- in the order captured, with what each said, and the message already posted.
--
-- Whoever reads the project reads it (a supervisor, the leader of its region,
-- whoever works there today), and so does a reassigned author for a day she
-- reported in while she may still send to that project (can_report_in): what
-- she sends late edits the day's message, and writing it from her own reports
-- alone would wipe out everyone else's. Definer rights for that last case:
-- her policies no longer show her the others' reports.
create function public.project_day_reports(p_project_id uuid, p_date date) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (
    public.is_supervisor()
    or public.is_project_member(p_project_id)
    or public.leads_project(p_project_id)
    or (
      public.can_report_in(p_project_id)
      and exists (
        select 1 from public.reports r
        where r.project_id = p_project_id and r.report_date = p_date and r.author_id = auth.uid()
      )
    )
  ) then
    raise exception 'No puedes leer el día de esta obra.' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'code', p.code,
      'name', p.name,
      'message_id', (
        select m.discord_message_id from public.project_day_messages m
        where m.project_id = p.id and m.report_date = p_date
      ),
      'reports', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', r.id,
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
                jsonb_build_object('description', b.description, 'category', b.category)
                order by b.created_at, b.id)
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
        where r.project_id = p.id and r.report_date = p_date
      ), '[]'::jsonb)
    )
    from public.projects p
    where p.id = p_project_id
  );
end;
$$;

revoke execute on function public.project_day_reports(uuid, date) from public, anon;
grant execute on function public.project_day_reports(uuid, date) to authenticated;

-- ─── The board by moments ────────────────────────────────────────────────────
-- One row per active project and moment that has reports on p_date, and one
-- row without a moment for a project with none: how many, the last one's time,
-- author and stamp, who works there, and up to three open blockers, the oldest
-- first. Aggregated here so the app never pulls a day of reports to count them.
--
-- With the caller's rights: the policies decide which projects and reports it
-- reaches. On top of that, a resident sees the project she works on today, not
-- one she left and may still send to.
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
  open_blockers text[]
)
language sql
stable
set search_path = ''
as $$
  select
    p.id,
    p.code,
    p.name,
    p.region,
    coalesce((
      select array_agg(a.user_name order by a.user_name)
      from public.project_assignments a
      where a.project_id = p.id and a.ended_at is null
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
        where x.project_id = p.id and x.status = 'abierto'
        order by x.created_at, x.id
        limit 3
      ) b
    ), '{}')
  from public.projects p
  left join lateral (
    select
      r.moment,
      count(*)::integer as reports,
      (array_agg(r.captured_at order by r.captured_at desc, r.id desc))[1] as last_at,
      (array_agg(r.author_name order by r.captured_at desc, r.id desc))[1] as last_by,
      (array_agg(r.site_status order by r.captured_at desc, r.id desc))[1] as last_site_status
    from public.reports r
    where r.project_id = p.id and r.report_date = p_date
    group by r.moment
  ) m on true
  where p.active
    and (
      public.is_supervisor()
      or public.is_project_member(p.id)
      or public.leads_region(p.region)
    )
  order by p.code, m.moment
$$;

revoke execute on function public.project_day_board(date) from public, anon;
grant execute on function public.project_day_board(date) to authenticated;
