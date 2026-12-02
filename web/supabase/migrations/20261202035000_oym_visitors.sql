-- Visitors at the farms: who came, in what, what they brought in and took out, and a record
-- nobody rewrites.
--
-- The company suffers thefts at its solar farms. Whoever is on site (an O&M technician, during
-- a visit or not; a resident engineer or a regional leader at a farm under construction) reports
-- that visitors came by voice and photo, and "there are unknown people" is a first-class case.
-- Every row here is EVIDENCE, like the visits: append-only for everyone, and (reports,
-- departures, media, transcripts, texts, reviews) chained by hash into `om_ledger` by the same
-- generic trigger the visits use, so a change made behind the triggers is found by
-- `verify_om_ledger()` with no change to it. The posts (which Discord message carries what) are
-- append-only but not chained: the server's bookkeeping, not something anybody said.
--
-- VISITORS ARE THIRD PARTIES who did not accept the app's terms, so what is kept is only what
-- serves the farm's security (B.2 of docs/klima-onsite/2026-12-02-oym-enmiendas.md):
--   * No ID number, phone number, address or birth date: no table has a column for them, and the
--     review (`extraction`) is what Claude is told to leave them out of. Names are kept ONLY as
--     said, inside that JSON. A test fails if a column of these tables is named for any of them.
--   * No face is processed: nothing here reads, stores or compares one. A photo is a file.
--   * NOTHING CARRIES WHERE THE REPORTER IS. No column, parameter or key of these tables is a
--     position, an accuracy or a distance. The writers read a fixed list of keys, so a client that
--     sends one leaves no trace of it.
--   * A plate is stored normalised (capitals, letters and digits only, 4 to 8) in `plates`, for
--     the search and the repeated-plate rule.
--
-- WHO WRITES WHAT. What the reporter claims is written with his own token: the report
-- (`record_visitor_report`), the departure, a file (`record_visitor_media`) and typed text. What
-- the SERVER derives (a transcript, a review, a failed review, where a post went) is written ONLY by
-- the reminders robot (`is_reminder_bot()`), never by the reporter's own token: otherwise a
-- reporter could plant a transcript, or a clean review that hides a real one. The server first
-- proves the author with his token (`visitor_report_for_publish`) and then signs the robot in for
-- those writes. A file carries what the SERVER measured of the exact bytes it stored.
--
-- WHO READS (B.2). The reporter, his own reports; the office (`is_supervisor()`: admin,
-- coordinator, quality; the auditors are part of it), every report with names and plates; a
-- regional leader, another resident or technician, the robot and `anon` NOTHING (the leaders
-- read the farm's thread, which has no names, plates or photos). The reader functions are
-- security definer with the caller check in their own `where`, and the phone's claims
-- (`client_*`, `device_id`) are out of the column grants: `visitor_report_detail` gives them to the
-- author and the auditors only.
--
-- NEVER BLOCK. Creating a report asks for no open visit, no location, no zone and no accepted
-- terms (the terms' clause on visitors is for whoever reports; nobody is stopped from the farm
-- work for not having decided). The only refusals are who may report where, the 15-day rule, and
-- a shape the database cannot store at all. Optional fields are stored empty when unreadable.
--
-- Locks on existing tables. Every one is held UNTIL THE MIGRATION COMMITS, so it runs in its own
-- short transaction (`begin; set local lock_timeout = '3s'; ...; commit;`):
--   * `projects`, `auth.users` and `om_visits`: SHARE ROW EXCLUSIVE while the foreign keys of the
--     new tables are created (reads go on, writes wait for the moment).
--   * Nothing else: no existing table is rewritten, altered or locked ACCESS EXCLUSIVE, no existing
--     function is replaced, and `storage.objects` is NOT touched here: the bucket and its policies
--     (and the two functions they call) are in `20261202034000_oym_visitor_storage`.
-- Run after `20261202034000_oym_visitor_storage` (its two functions read `om_visitor_reports`,
-- created here) and `20261202030000_oym_visit_report` (it reuses `om_media_consistent`, and
-- `om_try_uuid` from `20261202029000`).
--
-- THE COLUMNS OF A CHAINED TABLE NEVER CHANGE AFTER THE FIRST APPLY (see the visits migration's
-- header): what is hashed is `to_jsonb(row)`. `om_visitor_reports`, `om_visitor_departures`,
-- `om_visitor_media`, `om_visitor_transcripts`, `om_visitor_texts` and `om_visitor_reviews` are
-- pinned by a test, and so are the labels of the two enums. A table that needs more later gets a
-- new table next to it. Chain order, as in the visits migration: every function here does its
-- reads first and its one insert last; the first chained insert takes the ledger's lock, and no
-- other lock may be taken after it.

-- ─── Types ───────────────────────────────────────────────────────────────────

-- The five points the review checks (TypeScript: `VisitorPoint`, `features/visitors/points.ts`).
-- Adding a label is safe; renaming or removing one breaks the chain (a test pins the labels).
set local lock_timeout = '3s';

create type public.om_visitor_point as enum ('entidad', 'motivo', 'cuantos', 'permiso', 'materiales');
-- What went out to the farm's thread (TypeScript: `VisitorPostKind`).
create type public.om_visitor_post_kind as enum ('aviso', 'reporte', 'salida');

-- ─── Plates ──────────────────────────────────────────────────────────────────

-- Capitals, letters and digits only; null unless 4 to 8 characters are left. What `plates`
-- holds, and what a search compares.
create function public.om_normalize_plate(p_text text) returns text
language sql immutable
set search_path = ''
as $$
  select case when char_length(p.plate) between 4 and 8 then p.plate end
  from (select regexp_replace(upper(coalesce(p_text, '')), '[^A-Z0-9]', '', 'g') as plate) p
$$;

revoke execute on function public.om_normalize_plate(text) from public, anon, authenticated;

-- A BACKSTOP, not the rule (the server redacts first, `redactIdNumbers`): a run of 7 or more digits,
-- which may be split by single spaces, dots or dashes (an ID number, a phone number), becomes
-- «[número omitido]». Shorter numbers (hours, quantities, a plate's digits) and ISO dates are left
-- as they are. What is typed or transcribed is stored with this applied.
create function public.om_redact_numbers(p_text text) returns text
language sql immutable
set search_path = ''
as $$
  select regexp_replace(
    p_text,
    '(?<![0-9])(?!\d{4}-\d{2}-\d{2}(?![0-9]))[0-9](?:[ .-]?[0-9]){6,}',
    '[número omitido]', 'g')
$$;

revoke execute on function public.om_redact_numbers(text) from public, anon, authenticated;

-- ─── Tables ──────────────────────────────────────────────────────────────────

-- The arrival of one or more groups at a farm. The id is the phone's, so that a retry saves
-- nothing twice. No position, and nothing that names a visitor.
create table public.om_visitor_reports (
  id uuid primary key,
  project_id uuid not null references public.projects (id),
  -- The reporter's own visit at that farm, if he had one open; null otherwise.
  visit_id uuid references public.om_visits (id),
  reporter_id uuid not null references auth.users (id) on delete restrict,
  reporter_name text not null check (char_length(reporter_name) between 1 and 120),
  reporter_role text not null check (char_length(reporter_role) between 1 and 40),
  -- The first tap, in the corrected clock; and what the phone said, when it differs.
  reported_at timestamptz not null,
  client_reported_at timestamptz,
  -- The server's own time of the first arrival: never what the phone claims.
  received_at timestamptz not null default now(),
  -- He tapped «HAY DESCONOCIDOS».
  flagged_unknown boolean not null,
  platform public.client_platform not null,
  app_version text not null check (char_length(app_version) between 1 and 40),
  -- Which phone, as the phone says; empty when it said nothing usable (never a reason to refuse).
  device_id uuid
);
create index om_visitor_reports_project_reported_idx on public.om_visitor_reports (project_id, reported_at desc);
create index om_visitor_reports_reporter_reported_idx on public.om_visitor_reports (reporter_id, reported_at desc);
create index om_visitor_reports_reported_idx on public.om_visitor_reports (reported_at);
create index om_visitor_reports_visit_idx on public.om_visitor_reports (visit_id);
create index om_visitor_reports_device_idx on public.om_visitor_reports (device_id);

-- The departure: one per report; the first stays.
create table public.om_visitor_departures (
  report_id uuid primary key references public.om_visitor_reports (id),
  left_at timestamptz not null,
  client_left_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visitor_departures_left_idx on public.om_visitor_departures (left_at);

-- Files in the bucket `visitor-media`, at <report_id>/<media_id>.<ext>. No position, whatever the
-- kind: the server strips the metadata (GPS included) of a photo before it is stored. The same
-- rules as the files of a visit: the kind, the type and the extension say the same thing
-- (`om_media_consistent`), and the hash and size are what the server measured.
create table public.om_visitor_media (
  id uuid primary key,
  report_id uuid not null references public.om_visitor_reports (id),
  kind public.media_kind not null,
  storage_path text not null unique
    check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$'),
  -- The bare, lowercase type: exactly one of the three the server writes.
  mime text not null check (mime in ('image/jpeg', 'audio/webm', 'audio/mp4')),
  check (public.om_media_consistent(kind, mime, storage_path)),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer not null check (byte_size > 0),
  duration_s integer check (duration_s between 0 and 180),
  captured_at timestamptz not null,
  client_captured_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visitor_media_report_captured_idx on public.om_visitor_media (report_id, captured_at);

-- What a voice note says, once: with the document and phone numbers already covered by the server
-- (`redactIdNumbers`, before it calls `save_visitor_transcript`).
create table public.om_visitor_transcripts (
  media_id uuid primary key references public.om_visitor_media (id),
  transcript text not null check (char_length(transcript) <= 20000),
  saved_at timestamptz not null default now()
);

-- What the reporter typed. Each save is a row; the last by `written_at` is the text.
create table public.om_visitor_texts (
  id uuid primary key,
  report_id uuid not null references public.om_visitor_reports (id),
  body text not null check (char_length(body) <= 4000),
  written_at timestamptz not null,
  -- What the phone said when it differs from `written_at` (its clock was off or ahead).
  client_written_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visitor_texts_report_written_idx on public.om_visitor_texts (report_id, written_at desc);

-- One row per review; the last good one counts for display. `extraction` is the stored form of
-- `VisitorExtraction` (Spanish keys; `features/visitors/extraction.ts`), null when the review
-- failed. The facts the alert rules and the indexes use are COMPUTED HERE from that JSON when the
-- review is saved, never sent by anyone: how many, unknown people, not expected, taken out,
-- "they told me", and the normalised plates.
create table public.om_visitor_reviews (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.om_visitor_reports (id),
  extraction jsonb check (extraction is null
    or (jsonb_typeof(extraction) = 'object' and pg_column_size(extraction) <= 16384)),
  covered public.om_visitor_point[] not null default '{}',
  people_count integer check (people_count between 0 and 500),
  unknown_people boolean not null default false,
  not_expected boolean not null default false,
  materials_out boolean not null default false,
  told_by_others boolean not null default false,
  -- At most 10, one-dimensional, none null or empty: '*' stands for a null element, so it fails the pattern.
  plates text[] not null default '{}' check (
    cardinality(plates) <= 10 and coalesce(array_ndims(plates), 1) = 1
    and array_to_string(plates, ',', '*') ~ '^([A-Z0-9]{4,8}(,[A-Z0-9]{4,8})*)?$'
    and not ('' = any (plates))),
  failed boolean not null default false,
  review_ms integer check (review_ms >= 0),
  created_at timestamptz not null default now(),
  check (failed = (extraction is null))
);
create index om_visitor_reviews_report_created_idx on public.om_visitor_reviews (report_id, created_at desc);
create index om_visitor_reviews_plates_idx on public.om_visitor_reviews using gin (plates);

-- What went out to the farm's thread: the notice of unknown people, the report and the departure,
-- once each.
create table public.om_visitor_posts (
  report_id uuid not null references public.om_visitor_reports (id),
  kind public.om_visitor_post_kind not null,
  project_id uuid not null references public.projects (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now(),
  primary key (report_id, kind)
);
create index om_visitor_posts_project_idx on public.om_visitor_posts (project_id);

-- ─── Who reads what ──────────────────────────────────────────────────────────

-- The reporter reads his own; whoever reads every report (the office) reads all. Nobody else:
-- not a leader, not another resident or technician, not the robot, not anon. Nobody writes
-- directly: only the definer functions below do. (`can_read_visitor_report` is in
-- `20261202034000_oym_visitor_storage`, with the policies of the bucket.)
alter table public.om_visitor_reports enable row level security;
create policy om_visitor_reports_select on public.om_visitor_reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_supervisor());

alter table public.om_visitor_departures enable row level security;
create policy om_visitor_departures_select on public.om_visitor_departures for select to authenticated
  using (public.can_read_visitor_report(report_id));

alter table public.om_visitor_media enable row level security;
create policy om_visitor_media_select on public.om_visitor_media for select to authenticated
  using (public.can_read_visitor_report(report_id));

alter table public.om_visitor_transcripts enable row level security;
create policy om_visitor_transcripts_select on public.om_visitor_transcripts for select to authenticated
  using (exists (
    select 1 from public.om_visitor_media m
    where m.id = media_id and public.can_read_visitor_report(m.report_id)
  ));

alter table public.om_visitor_texts enable row level security;
create policy om_visitor_texts_select on public.om_visitor_texts for select to authenticated
  using (public.can_read_visitor_report(report_id));

alter table public.om_visitor_reviews enable row level security;
create policy om_visitor_reviews_select on public.om_visitor_reviews for select to authenticated
  using (public.can_read_visitor_report(report_id));

alter table public.om_visitor_posts enable row level security;
create policy om_visitor_posts_select on public.om_visitor_posts for select to authenticated
  using (public.can_read_visitor_report(report_id));

revoke all on public.om_visitor_reports, public.om_visitor_departures, public.om_visitor_media,
  public.om_visitor_transcripts, public.om_visitor_texts, public.om_visitor_reviews,
  public.om_visitor_posts from anon, authenticated;
-- What the phone only claims about its own clock and which phone it is is not for the office: the
-- columns that say it stay out of the grant (as in the visits), and the author and the auditors
-- read them through `visitor_report_detail`.
grant select (id, project_id, visit_id, reporter_id, reporter_name, reporter_role, reported_at, received_at,
  flagged_unknown, platform, app_version) on public.om_visitor_reports to authenticated;
grant select (report_id, left_at, received_at) on public.om_visitor_departures to authenticated;
grant select (id, report_id, kind, storage_path, mime, content_sha256, byte_size, duration_s, captured_at, received_at)
  on public.om_visitor_media to authenticated;
grant select (id, report_id, body, written_at, received_at) on public.om_visitor_texts to authenticated;
grant select on public.om_visitor_transcripts, public.om_visitor_reviews, public.om_visitor_posts to authenticated;

-- ─── Nothing is changed or deleted ───────────────────────────────────────────

create trigger om_visitor_reports_immutable before update or delete on public.om_visitor_reports
  for each row execute function public.om_forbid_change();
create trigger om_visitor_reports_no_truncate before truncate on public.om_visitor_reports
  for each statement execute function public.om_forbid_change();
create trigger om_visitor_departures_immutable before update or delete on public.om_visitor_departures
  for each row execute function public.om_forbid_change();
create trigger om_visitor_departures_no_truncate before truncate on public.om_visitor_departures
  for each statement execute function public.om_forbid_change();
create trigger om_visitor_media_immutable before update or delete on public.om_visitor_media
  for each row execute function public.om_forbid_change();
create trigger om_visitor_media_no_truncate before truncate on public.om_visitor_media
  for each statement execute function public.om_forbid_change();
create trigger om_visitor_transcripts_immutable before update or delete on public.om_visitor_transcripts
  for each row execute function public.om_forbid_change();
create trigger om_visitor_transcripts_no_truncate before truncate on public.om_visitor_transcripts
  for each statement execute function public.om_forbid_change();
create trigger om_visitor_texts_immutable before update or delete on public.om_visitor_texts
  for each row execute function public.om_forbid_change();
create trigger om_visitor_texts_no_truncate before truncate on public.om_visitor_texts
  for each statement execute function public.om_forbid_change();
create trigger om_visitor_reviews_immutable before update or delete on public.om_visitor_reviews
  for each row execute function public.om_forbid_change();
create trigger om_visitor_reviews_no_truncate before truncate on public.om_visitor_reviews
  for each statement execute function public.om_forbid_change();
create trigger om_visitor_posts_immutable before update or delete on public.om_visitor_posts
  for each row execute function public.om_forbid_change();
create trigger om_visitor_posts_no_truncate before truncate on public.om_visitor_posts
  for each statement execute function public.om_forbid_change();

-- ─── The chain ───────────────────────────────────────────────────────────────

-- The tables are new: there is nothing to chain before the triggers. The posts are not chained.
create trigger om_visitor_reports_chain after insert on public.om_visitor_reports
  for each row execute function public.om_ledger_append();
create trigger om_visitor_departures_chain after insert on public.om_visitor_departures
  for each row execute function public.om_ledger_append('report_id');
create trigger om_visitor_media_chain after insert on public.om_visitor_media
  for each row execute function public.om_ledger_append();
create trigger om_visitor_transcripts_chain after insert on public.om_visitor_transcripts
  for each row execute function public.om_ledger_append('media_id');
create trigger om_visitor_texts_chain after insert on public.om_visitor_texts
  for each row execute function public.om_ledger_append();
create trigger om_visitor_reviews_chain after insert on public.om_visitor_reviews
  for each row execute function public.om_ledger_append();

-- ─── Who may report where ────────────────────────────────────────────────────

-- NEVER LOSE A REPORT RECORDED OFFLINE: what was legitimate when it was recorded is not refused
-- at sync time. So a farm deactivated meanwhile still takes the report. A technician
-- (TypeScript: `UserRole.OM_TECHNICIAN`): any farm of his own kind (a test farm for a demo account,
-- a real one for everybody else), as `open_visit` does. A resident, a regional leader or an admin
-- (`UserRole.RESIDENT`, `REGIONAL_LEADER`, `ADMIN`): where he works today, his terrain's other
-- running farms included (`is_project_member`), or where he stopped working less than 15 days ago
-- (`can_report_in`, the grace a report already has). Nobody else: the office, the auditors, a role
-- nobody granted anything to, the robot, and nobody at a project he never had. A question with a
-- plain answer, never an error.
create function public.can_report_visitors_at(p_project_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and p_project_id is not null and exists (
    select 1 from public.projects p
    where p.id = p_project_id
      and case
        when public.is_om_technician() then p.is_test = public.is_demo_account()
        when public.jwt_role() in ('residente', 'lider_regional', 'admin')
          then public.is_project_member(p.id) or public.can_report_in(p.id)
        else false
      end
  )
$$;

revoke execute on function public.can_report_visitors_at(uuid) from public, anon;
grant execute on function public.can_report_visitors_at(uuid) to authenticated;

-- ─── Writing the report ──────────────────────────────────────────────────────

-- p_report: { id, projectId, visitId?, reportedAt, clientReportedAt?, flaggedUnknown, platform,
-- appVersion?, deviceId? }. Only these keys are read: any other (a coordinate, an accuracy, a
-- name) is ignored, not stored, not hashed. Who reports comes from the session. The id is the
-- phone's: the same report again saves nothing; an id that is somebody else's gets the SAME
-- answer as a farm one may not report at, so it neither reveals nor changes that row; the same id
-- for another farm is 22023. A time more than 10 minutes ahead of the server is the server's now,
-- with the claim kept; one older than 15 days is refused (it could no longer be reported). The
-- visit is kept only if it is his own, at that farm, under 15 days old: otherwise it is stored
-- empty, never a refusal. A version that is not the shape of a version is 'desconocida', a phone
-- id that is not a uuid is empty. `flaggedUnknown` is the exception: it must be a JSON boolean (22023
-- if not), and a replay of an own id with another value is 22023 too, never a silent success.
create function public.record_visitor_report(p_report jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_id uuid;
  v_project uuid;
  v_claimed timestamptz;
  v_reported timestamptz;
  v_client timestamptz;
  v_platform public.client_platform;
  v_app text;
  v_device uuid;
  v_visit uuid;
  v_flagged boolean;
  v_rows integer;
begin
  if v_uid is null then
    raise exception 'No puedes reportar visitantes ahí.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_report) is distinct from 'object' then
    raise exception 'Los datos del reporte no son válidos.' using errcode = '22023';
  end if;

  v_id := public.om_try_uuid(p_report ->> 'id');
  v_project := public.om_try_uuid(p_report ->> 'projectId');
  v_claimed := public.om_try_timestamptz(p_report ->> 'reportedAt');
  select k into v_platform from unnest(enum_range(null::public.client_platform)) k where k::text = p_report ->> 'platform';
  -- The ONE strict optional-looking field: `flaggedUnknown` is required and must be a JSON boolean. A
  -- mapping bug on the phone must fail loudly, never turn an alarm into an ordinary report.
  if jsonb_typeof(p_report -> 'flaggedUnknown') is distinct from 'boolean' then
    raise exception 'Los datos del reporte no son válidos.' using errcode = '22023';
  end if;
  v_flagged := (p_report ->> 'flaggedUnknown')::boolean;
  if v_id is null or v_project is null or v_claimed is null or v_platform is null then
    raise exception 'Los datos del reporte no son válidos.' using errcode = '22023';
  end if;

  -- Already saved by an earlier attempt: checked before anything else, so a late retry is never
  -- refused for what changed since (the farm, the clock, the visit).
  if exists (select 1 from public.om_visitor_reports r where r.id = v_id and r.reporter_id = v_uid) then
    -- The same id with another farm, or with another answer to «hay desconocidos», is not the same
    -- report: never a silent success that leaves the alarm off.
    if not exists (select 1 from public.om_visitor_reports r
                   where r.id = v_id and r.project_id = v_project and r.flagged_unknown = v_flagged) then
      raise exception 'Ese reporte ya existe con otros datos.' using errcode = '22023';
    end if;
    return;
  end if;
  if exists (select 1 from public.om_visitor_reports r where r.id = v_id)
     or not public.can_report_visitors_at(v_project) then
    raise exception 'No puedes reportar visitantes ahí.' using errcode = '42501';
  end if;

  v_reported := case when v_claimed > v_now + interval '10 minutes' then v_now else v_claimed end;
  if v_reported < v_now - interval '15 days' then
    raise exception 'Ese reporte es demasiado antiguo.' using errcode = '22023';
  end if;
  v_client := coalesce(public.om_try_timestamptz(p_report ->> 'clientReportedAt'),
                       case when v_reported <> v_claimed then v_claimed end);

  v_visit := public.om_try_uuid(p_report ->> 'visitId');
  if v_visit is not null and not exists (
    select 1 from public.om_visits v
    where v.id = v_visit and v.technician_id = v_uid and v.project_id = v_project
      and v.opened_at >= v_now - interval '15 days'
  ) then
    v_visit := null;
  end if;

  v_device := case
    when jsonb_typeof(p_report -> 'deviceId') = 'string'
      and p_report ->> 'deviceId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (p_report ->> 'deviceId')::uuid
  end;
  -- Free text from the phone is never stored as it comes: the version must be the shape of a
  -- version (1.2, 1.2.3, 1.2.3-beta.2, 1.2.3+45), whatever else is 'desconocida'. That keeps a
  -- position (or anything) from travelling in it.
  v_app := case
    when jsonb_typeof(p_report -> 'appVersion') = 'string'
      and p_report ->> 'appVersion' ~ '^[0-9]+(\.[0-9]+){1,3}(-[A-Za-z][0-9A-Za-z.]*)?(\+[0-9A-Za-z]+)?$'
      and char_length(p_report ->> 'appVersion') <= 40
    then p_report ->> 'appVersion'
    else 'desconocida'
  end;

  insert into public.om_visitor_reports (
    id, project_id, visit_id, reporter_id, reporter_name, reporter_role, reported_at, client_reported_at,
    received_at, flagged_unknown, platform, app_version, device_id
  ) values (
    v_id, v_project, v_visit, v_uid, left(public.author_display_name(), 120), left(public.jwt_role(), 40),
    v_reported, v_client, clock_timestamp(), v_flagged, v_platform, v_app, v_device
  )
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 and not exists (select 1 from public.om_visitor_reports r where r.id = v_id and r.reporter_id = v_uid) then
    -- Somebody saved this id between the check and the insert: the same answer as above.
    raise exception 'No puedes reportar visitantes ahí.' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.record_visitor_report(jsonb) from public, anon;
grant execute on function public.record_visitor_report(jsonb) to authenticated;

-- The "they left" mark: the author, on a report under 15 days old, once (the second changes
-- nothing and fails with nothing). Never before the arrival, never ahead of the server; the
-- phone's claim is kept when it was moved. Anyone else, or a report that does not exist, gets
-- the same refusal.
create function public.record_visitor_departure(
  p_report_id uuid, p_left_at timestamptz, p_client_left_at timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_reported timestamptz;
  v_left timestamptz;
begin
  if auth.uid() is null or p_report_id is null then
    raise exception 'No puedes marcar la salida de ese reporte.' using errcode = '42501';
  end if;
  -- His own departure already saved: a late retry is a no-op, not a refusal for age.
  if exists (select 1 from public.om_visitor_departures d join public.om_visitor_reports r on r.id = d.report_id
             where d.report_id = p_report_id and r.reporter_id = auth.uid()) then
    return;
  end if;
  if not public.can_write_visitor_report(p_report_id) then
    raise exception 'No puedes marcar la salida de ese reporte.' using errcode = '42501';
  end if;

  select r.reported_at into v_reported from public.om_visitor_reports r where r.id = p_report_id;
  v_left := greatest(least(coalesce(p_left_at, v_now), v_now), v_reported);

  insert into public.om_visitor_departures (report_id, left_at, client_left_at, received_at)
  values (
    p_report_id, v_left,
    coalesce(p_client_left_at, case when p_left_at is distinct from v_left then p_left_at end),
    clock_timestamp()
  )
  on conflict (report_id) do nothing;
end;
$$;

revoke execute on function public.record_visitor_departure(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.record_visitor_departure(uuid, timestamptz, timestamptz) to authenticated;

-- p_media: { id, reportId, kind, storagePath, mime, contentSha256, byteSize, durationS?,
-- capturedAt?, clientCapturedAt? }. The author, on a report under 15 days old. The path must be
-- `<reportId>/<id>.<ext>`: the report's own folder; the kind, the type and the extension must say
-- the same thing; the hash is 64 lowercase hex digits and the size a whole number above zero
-- (22023 if not). Repeatable: the same file again saves nothing and says nothing about whose it
-- is; but the same id of his own report with ANOTHER hash is 22023: a file is never overwritten,
-- not even in the record. What is optional is stored empty when it cannot be read. There is no
-- key for a position, and none is read.
create function public.record_visitor_media(p_media jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_id uuid;
  v_report uuid;
  v_kind public.media_kind;
  v_path text;
  v_mime text;
  v_hash text;
  v_size integer;
  v_duration integer;
  c_max_media constant integer := 40; -- OM_VISITOR_MAX_MEDIA: files of one report
  v_captured timestamptz;
  v_client timestamptz;
begin
  if jsonb_typeof(p_media) is distinct from 'object' then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;
  v_id := public.om_try_uuid(p_media ->> 'id');
  v_report := public.om_try_uuid(p_media ->> 'reportId');
  if v_uid is null or v_report is null or not public.can_write_visitor_report(v_report) then
    raise exception 'No puedes agregar archivos a ese reporte.' using errcode = '42501';
  end if;

  select k into v_kind from unnest(enum_range(null::public.media_kind)) k where k::text = p_media ->> 'kind';
  v_path := case when jsonb_typeof(p_media -> 'storagePath') = 'string' then p_media ->> 'storagePath' end;
  -- The bare, lowercase type (`audio/webm;codecs=opus` is `audio/webm`).
  v_mime := case when jsonb_typeof(p_media -> 'mime') = 'string'
                 then lower(btrim(split_part(p_media ->> 'mime', ';', 1))) end;
  v_hash := case when jsonb_typeof(p_media -> 'contentSha256') = 'string' then p_media ->> 'contentSha256' end;
  -- A case inside a case: the cast of what is not a number is never evaluated.
  v_size := case when jsonb_typeof(p_media -> 'byteSize') = 'number' then
              case when (p_media ->> 'byteSize')::numeric between 1 and 2147483647
                        and (p_media ->> 'byteSize')::numeric = trunc((p_media ->> 'byteSize')::numeric)
                   then (p_media ->> 'byteSize')::numeric::integer end
            end;
  if v_id is null or v_kind is null or v_mime is null or char_length(v_mime) > 80
     or v_path is null or v_path !~* ('^' || v_report::text || '/' || v_id::text || '\.[a-z0-9]{2,5}$')
     or v_hash is null or v_hash !~ '^[0-9a-f]{64}$' or v_size is null then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;
  if not public.om_media_consistent(v_kind, v_mime, v_path) then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;
  -- The same file again is the same file: the record is never overwritten with another content.
  if exists (select 1 from public.om_visitor_media m
             where m.id = v_id and m.report_id = v_report and m.content_sha256 <> v_hash) then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;

  -- A report holds at most 40 files; the same file again is a replay, never a refusal for this.
  if not exists (select 1 from public.om_visitor_media m where m.id = v_id)
     and (select count(*) from public.om_visitor_media m where m.report_id = v_report) >= c_max_media then
    raise exception 'Ese reporte ya tiene todos los archivos que admite.' using errcode = '22023';
  end if;

  v_duration := case when v_kind = 'audio' and jsonb_typeof(p_media -> 'durationS') = 'number' then
                  case when (p_media ->> 'durationS')::numeric between 0 and 180
                       then round((p_media ->> 'durationS')::numeric)::integer end
                end;
  v_captured := public.om_try_timestamptz(p_media ->> 'capturedAt');
  v_client := public.om_try_timestamptz(p_media ->> 'clientCapturedAt');
  -- No time, or one ahead of the server (a clock that is off), is the server's now, and the claim stays.
  if v_captured is null then
    v_captured := v_now;
  elsif v_captured > v_now + interval '10 minutes' then
    v_client := coalesce(v_client, v_captured);
    v_captured := v_now;
  end if;

  insert into public.om_visitor_media (
    id, report_id, kind, storage_path, mime, content_sha256, byte_size, duration_s, captured_at,
    client_captured_at, received_at
  ) values (
    v_id, v_report, v_kind, lower(v_path), v_mime, v_hash, v_size, v_duration, v_captured,
    v_client, clock_timestamp()
  )
  on conflict do nothing;
end;
$$;

revoke execute on function public.record_visitor_media(jsonb) from public, anon;
grant execute on function public.record_visitor_media(jsonb) to authenticated;

-- What a voice note says, once. Written by the server (the reminders robot), never by the
-- reporter's own token: the transcript is what the audio SAYS, which only the server heard, and it
-- arrives with the document and phone numbers already covered (and covered again here, as a backstop). No age limit: a review that ran
-- late still keeps what it paid for. A second text for the same note changes nothing. The note
-- must exist and be audio (22023: a transcript of nothing is a bug, not a refusal).
create function public.save_visitor_transcript(p_media_id uuid, p_transcript text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind public.media_kind;
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede agregar una transcripción.' using errcode = '42501';
  end if;
  select m.kind into v_kind from public.om_visitor_media m where m.id = p_media_id;
  if not found then
    raise exception 'Ese archivo no existe.' using errcode = '22023';
  end if;
  if v_kind <> 'audio' or p_transcript is null then
    raise exception 'Solo un audio tiene transcripción.' using errcode = '22023';
  end if;

  insert into public.om_visitor_transcripts (media_id, transcript, saved_at)
  values (p_media_id, left(public.om_redact_numbers(p_transcript), 20000), clock_timestamp())
  on conflict (media_id) do nothing;
end;
$$;

revoke execute on function public.save_visitor_transcript(uuid, text) from public, anon;
grant execute on function public.save_visitor_transcript(uuid, text) to authenticated;

-- What the reporter typed: a row each time, the last by `written_at` is the text; an empty body
-- clears it. The author, on a report under 15 days old. A time ahead of the server is its now
-- (the claim stays in `client_written_at`). The same id again saves nothing. Long digit runs (ID and
-- phone numbers) are covered before it is stored: a backstop for what the server already redacted.
-- Covering can make the text longer than it came (seven digits become «[número omitido]»), so what
-- is stored is cut to the 4.000 the table keeps: a text is never refused for what was covered in it.
create function public.save_visitor_text(
  p_report_id uuid, p_text_id uuid, p_body text, p_written_at timestamptz, p_client_written_at timestamptz default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_written timestamptz;
  v_client timestamptz := p_client_written_at;
  c_max_texts constant integer := 100; -- OM_VISITOR_MAX_TEXTS: saves of one report
begin
  if auth.uid() is null or not public.can_write_visitor_report(p_report_id) then
    raise exception 'No puedes agregar texto a ese reporte.' using errcode = '42501';
  end if;
  if p_text_id is null or p_body is null or char_length(p_body) > 4000 then
    raise exception 'El texto no es válido.' using errcode = '22023';
  end if;
  -- A report holds at most 100 saves of its text; the same one again is a replay.
  if not exists (select 1 from public.om_visitor_texts t where t.id = p_text_id)
     and (select count(*) from public.om_visitor_texts t where t.report_id = p_report_id) >= c_max_texts then
    raise exception 'Ese reporte ya tiene todo el texto que admite.' using errcode = '22023';
  end if;

  v_written := coalesce(p_written_at, v_now);
  if v_written > v_now + interval '10 minutes' then
    v_client := coalesce(v_client, v_written);
    v_written := v_now;
  end if;

  insert into public.om_visitor_texts (id, report_id, body, written_at, client_written_at, received_at)
  values (p_text_id, p_report_id, left(public.om_redact_numbers(p_body), 4000), v_written, v_client, clock_timestamp())
  on conflict (id) do nothing;
end;
$$;

revoke execute on function public.save_visitor_text(uuid, uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.save_visitor_text(uuid, uuid, text, timestamptz, timestamptz) to authenticated;

-- ─── The review ──────────────────────────────────────────────────────────────

-- A review is added, never replaced. Written by the server (the reminders robot) only: a
-- reporter's own token is refused, so he cannot append a "clean" review after a real one. The
-- report must exist and be under 15 days old. The facts are COMPUTED from the JSON, which is the
-- TypeScript `VisitorExtraction` in its stored form (`extractionJson`; its Spanish keys and
-- literals are below, each with its enum):
--   grupos[*].tipo = 'desconocido'          `VisitorKind.UNKNOWN`
--   grupos[*].esperados = 'no_esperados'    `VisitorExpectation.NOT_EXPECTED`
--   fuente = 'me_contaron'                  `VisitorSource.TOLD`
--   grupos[*].cantidad, .sacaron[], .vehiculos[*].placa
-- `people_count` is the sum of the groups' counts (each 0 to 500, the total capped at 500), null
-- when no group said one; `not_expected` is also true for unknown people; `materials_out` is any
-- group with something in `sacaron`; `plates` are the plates normalised, distinct, in the order
-- said, ten at most. A shape that is not the one expected leaves the default, never an error: the
-- only refusals are an extraction that is not an object, or too large to keep (22023).
-- `created_at` is the instant of the insert (not the transaction's), so two reviews always have an order.
create function public.apply_visitor_review(
  p_report_id uuid, p_extraction jsonb, p_covered public.om_visitor_point[], p_review_ms integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_groups jsonb;
  v_people integer;
  v_unknown boolean;
  v_not_expected boolean;
  v_out boolean;
  v_told boolean;
  v_plates text[];
  v_covered public.om_visitor_point[];
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede agregar una revisión.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.om_visitor_reports r
    where r.id = p_report_id and r.reported_at >= public.report_clock() - interval '15 days'
  ) then
    raise exception 'No puedes agregar una revisión a ese reporte.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_extraction) is distinct from 'object' or pg_column_size(p_extraction) > 16384 then
    raise exception 'Los datos de la revisión no son válidos.' using errcode = '22023';
  end if;

  v_groups := case when jsonb_typeof(p_extraction -> 'grupos') = 'array' then p_extraction -> 'grupos' else '[]'::jsonb end;

  select case when count(x.n) = 0 then null else least(500, sum(x.n))::integer end into v_people
  from (
    select case when jsonb_typeof(g -> 'cantidad') = 'number'
                then greatest(0, least(500, trunc((g ->> 'cantidad')::numeric))) end as n
    from jsonb_array_elements(v_groups) g
  ) x;

  select coalesce(bool_or(g ->> 'tipo' = 'desconocido'), false),
         coalesce(bool_or(g ->> 'esperados' = 'no_esperados'), false),
         coalesce(bool_or(case when jsonb_typeof(g -> 'sacaron') = 'array'
                               then jsonb_array_length(g -> 'sacaron') > 0 else false end), false)
  into v_unknown, v_not_expected, v_out
  from jsonb_array_elements(v_groups) g;
  v_not_expected := v_not_expected or v_unknown;
  v_told := p_extraction ->> 'fuente' = 'me_contaron';

  select coalesce(array_agg(t.plate order by t.first_ord), '{}') into v_plates
  from (
    select q.plate, min(q.ord) as first_ord
    from (
      select public.om_normalize_plate(veh.v ->> 'placa') as plate, grp.n * 1000 + veh.n as ord
      from jsonb_array_elements(v_groups) with ordinality as grp(g, n),
           lateral jsonb_array_elements(case when jsonb_typeof(grp.g -> 'vehiculos') = 'array'
                                             then grp.g -> 'vehiculos' else '[]'::jsonb end) with ordinality as veh(v, n)
      where jsonb_typeof(veh.v -> 'placa') = 'string'
    ) q
    where q.plate is not null
    group by q.plate
    order by min(q.ord)
    limit 10
  ) t;

  -- Each point once, in the order of the type.
  select coalesce(array_agg(p order by p), '{}') into v_covered
  from (select distinct p from unnest(coalesce(p_covered, '{}')) p) d;

  insert into public.om_visitor_reviews (
    report_id, extraction, covered, people_count, unknown_people, not_expected, materials_out,
    told_by_others, plates, failed, review_ms, created_at
  ) values (
    p_report_id, p_extraction, v_covered, v_people, v_unknown, v_not_expected, v_out,
    coalesce(v_told, false), v_plates, false, greatest(p_review_ms, 0), clock_timestamp()
  );
end;
$$;

revoke execute on function public.apply_visitor_review(uuid, jsonb, public.om_visitor_point[], integer) from public, anon;
grant execute on function public.apply_visitor_review(uuid, jsonb, public.om_visitor_point[], integer) to authenticated;

-- A review that could not finish: counted and timed. Written by the server (the robot) only, with
-- no age limit. When the report's latest review is already a failure of the last 10 minutes this
-- adds nothing: a phone that retries in a loop cannot grow the chain.
create function public.record_visitor_review_failure(p_report_id uuid, p_review_ms integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede agregar una revisión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.om_visitor_reports r where r.id = p_report_id) then
    raise exception 'No puedes agregar una revisión a ese reporte.' using errcode = '42501';
  end if;
  if exists (
    select 1 from (
      select r.failed, r.created_at from public.om_visitor_reviews r
      where r.report_id = p_report_id order by r.created_at desc, r.id desc limit 1
    ) last where last.failed and last.created_at > clock_timestamp() - interval '10 minutes'
  ) then
    return;
  end if;

  insert into public.om_visitor_reviews (report_id, extraction, covered, failed, review_ms, created_at)
  values (p_report_id, null, '{}', true, greatest(p_review_ms, 0), clock_timestamp());
end;
$$;

revoke execute on function public.record_visitor_review_failure(uuid, integer) from public, anon;
grant execute on function public.record_visitor_review_failure(uuid, integer) to authenticated;

-- ─── Reading the report ──────────────────────────────────────────────────────

-- One review as JSON, or null. Internal: used by the readers below. `p_only_good` gives the
-- latest review that did not fail, for DISPLAY and POSTING. An alert reads EVERY review that did
-- not fail (a later voice note can retract what an earlier one said, and a retraction is not a
-- reason to stop looking): see `evaluate_visitor_alerts`.
create function public.om_visitor_review_json(p_report_id uuid, p_only_good boolean) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'createdAt', r.created_at, 'failed', r.failed, 'extraction', r.extraction,
    'covered', to_jsonb(r.covered), 'peopleCount', r.people_count, 'unknownPeople', r.unknown_people,
    'notExpected', r.not_expected, 'materialsOut', r.materials_out, 'toldByOthers', r.told_by_others,
    'plates', to_jsonb(r.plates), 'reviewMs', r.review_ms)
  from public.om_visitor_reviews r
  where r.report_id = p_report_id and (not p_only_good or not r.failed)
  order by r.created_at desc, r.id desc
  limit 1
$$;

revoke execute on function public.om_visitor_review_json(uuid, boolean) from public, anon, authenticated;

-- The report's last text, as JSON; null when there is none or it was cleared.
create function public.om_visitor_text_json(p_report_id uuid) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'body', t.body, 'writtenAt', t.written_at, 'receivedAt', t.received_at)
  from (
    select x.* from public.om_visitor_texts x where x.report_id = p_report_id
    order by x.written_at desc, x.received_at desc, x.id desc limit 1
  ) t
  where t.body <> ''
$$;

revoke execute on function public.om_visitor_text_json(uuid) from public, anon, authenticated;

-- The report's files, with what each says, in the order they were taken.
create function public.om_visitor_media_json(p_report_id uuid) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'kind', m.kind, 'storagePath', m.storage_path, 'mime', m.mime, 'durationS', m.duration_s,
    'contentSha256', m.content_sha256, 'byteSize', m.byte_size, 'capturedAt', m.captured_at,
    'receivedAt', m.received_at, 'transcript', t.transcript, 'transcriptSavedAt', t.saved_at
  ) order by m.captured_at, m.id), '[]'::jsonb)
  from public.om_visitor_media m
  left join public.om_visitor_transcripts t on t.media_id = m.id
  where m.report_id = p_report_id
$$;

revoke execute on function public.om_visitor_media_json(uuid) from public, anon, authenticated;

-- What the server needs to post the report and to read it: the report, the farm (code, name,
-- thread, whether it operates), the departure, the last review (and the last one that did not
-- fail), the last text, the files with their transcripts, and what already went out. The AUTHOR's
-- only: the office reads through `visitor_report_detail`, and the robot reads nothing here.
create function public.visitor_report_for_publish(p_report_id uuid) returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'report', jsonb_build_object('id', r.id, 'projectId', r.project_id, 'visitId', r.visit_id,
      'reporterName', r.reporter_name, 'reporterRole', r.reporter_role, 'reportedAt', r.reported_at,
      'receivedAt', r.received_at, 'flaggedUnknown', r.flagged_unknown),
    'departure', (select jsonb_build_object('leftAt', d.left_at, 'receivedAt', d.received_at)
                  from public.om_visitor_departures d where d.report_id = r.id),
    'farm', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'discordThreadId', p.discord_thread_id,
      'inOperation', p.in_operation),
    'review', public.om_visitor_review_json(r.id, false),
    'goodReview', public.om_visitor_review_json(r.id, true),
    'text', public.om_visitor_text_json(r.id),
    -- When the server last received ANY text, an empty one (a clearing) included: the text above
    -- is null when it was cleared, and a clearing after the last review is news too.
    'textsReceivedAt', (select max(t.received_at) from public.om_visitor_texts t where t.report_id = r.id),
    'media', public.om_visitor_media_json(r.id),
    'posts', (select coalesce(jsonb_agg(jsonb_build_object('kind', o.kind, 'messageId', o.discord_message_id,
                'postedAt', o.posted_at) order by o.posted_at, o.kind), '[]'::jsonb)
              from public.om_visitor_posts o where o.report_id = r.id)
  ) into v_result
  from public.om_visitor_reports r join public.projects p on p.id = r.project_id
  where r.id = p_report_id and r.reporter_id = auth.uid();

  if v_result is null then
    raise exception 'No puedes ver ese reporte.' using errcode = '42501';
  end if;
  return v_result;
end;
$$;

revoke execute on function public.visitor_report_for_publish(uuid) from public, anon;
grant execute on function public.visitor_report_for_publish(uuid) to authenticated;

-- The whole report for whoever may read it (its author, or the office, auditors included), every
-- review newest first. Without the ids of Discord. What the PHONE said (its own times, which
-- phone) is in `claims`, only for the author and the auditors; null for the rest of the office.
create function public.visitor_report_detail(p_report_id uuid) returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'report', jsonb_build_object('id', r.id, 'projectId', r.project_id, 'visitId', r.visit_id,
      'reporterName', r.reporter_name, 'reporterRole', r.reporter_role, 'reportedAt', r.reported_at,
      'receivedAt', r.received_at, 'flaggedUnknown', r.flagged_unknown, 'platform', r.platform,
      'appVersion', r.app_version),
    'farm', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name),
    'departure', (select jsonb_build_object('leftAt', d.left_at, 'receivedAt', d.received_at)
                  from public.om_visitor_departures d where d.report_id = r.id),
    'media', public.om_visitor_media_json(r.id),
    'texts', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'body', t.body, 'writtenAt', t.written_at,
                'receivedAt', t.received_at) order by t.written_at, t.id), '[]'::jsonb)
              from public.om_visitor_texts t where t.report_id = r.id),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'createdAt', v.created_at, 'failed', v.failed,
                'extraction', v.extraction, 'covered', to_jsonb(v.covered), 'peopleCount', v.people_count,
                'unknownPeople', v.unknown_people, 'notExpected', v.not_expected, 'materialsOut', v.materials_out,
                'toldByOthers', v.told_by_others, 'plates', to_jsonb(v.plates), 'reviewMs', v.review_ms)
                order by v.created_at desc, v.id desc), '[]'::jsonb)
                from public.om_visitor_reviews v where v.report_id = r.id),
    'posts', (select coalesce(jsonb_agg(jsonb_build_object('kind', o.kind, 'postedAt', o.posted_at)
                order by o.posted_at, o.kind), '[]'::jsonb)
              from public.om_visitor_posts o where o.report_id = r.id),
    'claims', case when r.reporter_id = auth.uid() or public.is_auditor() then jsonb_build_object(
      'clientReportedAt', r.client_reported_at, 'deviceId', r.device_id,
      'clientLeftAt', (select d.client_left_at from public.om_visitor_departures d where d.report_id = r.id),
      'media', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'clientCapturedAt', m.client_captured_at)
                  order by m.captured_at, m.id), '[]'::jsonb)
                from public.om_visitor_media m where m.report_id = r.id),
      'texts', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'clientWrittenAt', t.client_written_at)
                  order by t.written_at, t.id), '[]'::jsonb)
                from public.om_visitor_texts t where t.report_id = r.id)
    ) end
  ) into v_result
  from public.om_visitor_reports r join public.projects p on p.id = r.project_id
  where r.id = p_report_id and (r.reporter_id = auth.uid() or public.is_supervisor());

  if v_result is null then
    raise exception 'No puedes ver ese reporte.' using errcode = '42501';
  end if;
  return v_result;
end;
$$;

revoke execute on function public.visitor_report_detail(uuid) from public, anon;
grant execute on function public.visitor_report_detail(uuid) to authenticated;

-- The reports of a span of days (Bogotá's days), newest first, one page at a time: the office
-- reads all, a reporter his own, anyone else nothing (no rows, not an error). The span is at most
-- 31 days, or 366 with a plate (normalised; found through the GIN index of the reviews: ANY review
-- that did not fail names it, since a later one that corrects the plate must not hide the first
-- from a search). The facts shown are those of the last review that did not fail: for DISPLAY.
create function public.visitor_reports_between(
  p_from date, p_to date, p_plate text, p_limit integer, p_offset integer
)
returns table (
  id uuid, project_id uuid, code text, name text, reporter_name text, reported_at timestamptz,
  left_at timestamptz, flagged_unknown boolean, unknown_people boolean, not_expected boolean,
  materials_out boolean, people_count integer, entities text[], plates text[], visit_id uuid, published boolean
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_filter boolean := p_plate is not null and btrim(p_plate) <> '';
  v_plate text := public.om_normalize_plate(p_plate);
  v_max_days integer := case when p_plate is not null and btrim(p_plate) <> '' then 366 else 31 end;
begin
  if auth.uid() is null then
    raise exception 'No puedes ver reportes de visitantes.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from
     or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0
     or p_to - p_from + 1 > v_max_days then
    raise exception 'Página o rango fuera de límites.' using errcode = '22023';
  end if;
  if v_filter and v_plate is null then
    return;
  end if;

  return query
  select r.id, r.project_id, p.code, p.name, r.reporter_name, r.reported_at, d.left_at, r.flagged_unknown,
    coalesce(l.unknown_people, false), coalesce(l.not_expected, false), coalesce(l.materials_out, false),
    l.people_count,
    coalesce((select array_agg(distinct e.entity order by e.entity)
              from jsonb_array_elements(case when jsonb_typeof(l.extraction -> 'grupos') = 'array'
                                             then l.extraction -> 'grupos' else '[]'::jsonb end) g,
                   lateral (select g ->> 'entidad' as entity) e
              where jsonb_typeof(g -> 'entidad') = 'string' and btrim(g ->> 'entidad') <> ''), '{}'),
    coalesce(l.plates, '{}'), r.visit_id,
    exists (select 1 from public.om_visitor_posts o where o.report_id = r.id and o.kind = 'reporte')
  from public.om_visitor_reports r
  join public.projects p on p.id = r.project_id
  left join public.om_visitor_departures d on d.report_id = r.id
  left join lateral (
    select x.extraction, x.people_count, x.unknown_people, x.not_expected, x.materials_out, x.plates
    from public.om_visitor_reviews x
    where x.report_id = r.id and not x.failed
    order by x.created_at desc, x.id desc
    limit 1
  ) l on true
  where (r.reporter_id = auth.uid() or public.is_supervisor())
    and r.reported_at >= (p_from::timestamp at time zone 'America/Bogota')
    and r.reported_at < ((p_to + 1)::timestamp at time zone 'America/Bogota')
    and (not v_filter or r.id in (
      select y.report_id from public.om_visitor_reviews y where y.plates @> array[v_plate] and not y.failed))
  order by r.reported_at desc, r.id desc
  limit p_limit offset p_offset;
end;
$$;

revoke execute on function public.visitor_reports_between(date, date, text, integer, integer) from public, anon;
grant execute on function public.visitor_reports_between(date, date, text, integer, integer) to authenticated;

-- ─── Where it was posted ─────────────────────────────────────────────────────

-- The report's message in the farm's thread: once for each kind, the first stays, and the stored
-- id is returned (a retry that posted twice learns which message is the report's). Written by the
-- server (the robot) only, once the author was proven with his own token; the report must exist.
create function public.record_visitor_post(
  p_report_id uuid, p_kind public.om_visitor_post_kind, p_message_id text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_stored text;
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede registrar una publicación.' using errcode = '42501';
  end if;
  select r.project_id into v_project from public.om_visitor_reports r where r.id = p_report_id;
  if not found then
    raise exception 'No puedes registrar esa publicación.' using errcode = '42501';
  end if;
  if p_kind is null or p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'El identificador del mensaje no es válido.' using errcode = '22023';
  end if;

  insert into public.om_visitor_posts (report_id, kind, project_id, discord_message_id, posted_at)
  values (p_report_id, p_kind, v_project, p_message_id, clock_timestamp())
  on conflict (report_id, kind) do nothing;

  select o.discord_message_id into v_stored from public.om_visitor_posts o
  where o.report_id = p_report_id and o.kind = p_kind;
  return v_stored;
end;
$$;

revoke execute on function public.record_visitor_post(uuid, public.om_visitor_post_kind, text) from public, anon;
grant execute on function public.record_visitor_post(uuid, public.om_visitor_post_kind, text) to authenticated;

-- ─── The server's service key ────────────────────────────────────────────────

-- It writes nothing of the report and runs none of the internals. (Where the role does not
-- exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke select, insert, update, delete, truncate on public.om_visitor_reports, public.om_visitor_departures,
      public.om_visitor_media, public.om_visitor_transcripts, public.om_visitor_texts,
      public.om_visitor_reviews, public.om_visitor_posts from service_role;
    revoke execute on function public.om_normalize_plate(text) from service_role;
    revoke execute on function public.om_redact_numbers(text) from service_role;
    revoke execute on function public.om_visitor_review_json(uuid, boolean) from service_role;
    revoke execute on function public.om_visitor_text_json(uuid) from service_role;
    revoke execute on function public.om_visitor_media_json(uuid) from service_role;
  end if;
end $$;
