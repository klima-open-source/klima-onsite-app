-- The report of a visit: voice notes and photos, what was typed, what Claude made of them,
-- and where each thing was posted.
--
-- A technician reports what he came to do, what he did and what he found, by voice, photo
-- and text, from his own visit. Every row here is evidence like the visit itself: append-only
-- for everyone, and (media, transcripts, texts, reviews) chained by hash into `om_ledger`.
-- The posts (which Discord message carries what) are append-only but not chained: they are
-- the server's bookkeeping of where a report went, not something the technician said.
--
-- WHO WRITES WHAT. What the technician claims (`record_visit_media`, `save_visit_text`) is written
-- with his own token. What the SERVER derives from it (a transcript, a review, a failed review,
-- where a post went) is written ONLY by the reminders robot (`is_reminder_bot()`), never by the
-- technician's own token: otherwise a technician could plant a transcript, or a clean review that
-- hides a real one. The server first proves the author with his token (`visit_for_publish`), and
-- then signs the robot in for those writes. Every file also carries what the SERVER measured of
-- the exact bytes it stored (`content_sha256`, `byte_size`).
--
-- Additive only: nothing that exists changes its signature or its body.
--
-- NOTHING HERE CARRIES WHERE A PERSON IS. No column, parameter or key of these tables is a
-- position, an accuracy or a distance, and a file carries none: the server strips the GPS
-- (and all other metadata) of a photo before it is stored (`server/utils/photo-privacy.ts`).
-- Never refuse a report for what it says: the only refusals are who may write, the 15-day
-- rule, and a shape the database cannot store at all.
--
-- Locks on existing tables. Every one is held UNTIL THE MIGRATION COMMITS, so it runs in its
-- own short transaction (`begin; set local lock_timeout = '3s'; ...; commit;`):
--   * `om_visits` and `projects`: SHARE ROW EXCLUSIVE while the foreign keys of the new tables
--     are created (reads go on, writes wait for the moment).
--   * Nothing else: no existing table is rewritten, altered or locked ACCESS EXCLUSIVE, and
--     `storage.objects` is NOT touched here. The bucket, its policies and `om_try_uuid` are in
--     `20261202029000_oym_visit_storage`, which takes that lock alone and for milliseconds.
-- Run after `20261202029000_oym_visit_storage` (which needs `can_write_visit` from
-- `20261202020000_oym_visits`: the chain, `om_forbid_change` and `can_write_visit`).
--
-- THE COLUMNS OF A CHAINED TABLE NEVER CHANGE AFTER THE FIRST APPLY (see the visits
-- migration's header): `om_visit_media`, `om_media_transcripts`, `om_visit_texts` and
-- `om_visit_reviews` are pinned by a test, and so are the labels of `om_visit_point`.
-- Chain order, as in the visits migration: do every read first, then insert; the first
-- chained insert takes the ledger's lock, and no other lock may be taken after it.

-- ─── Types ───────────────────────────────────────────────────────────────────

-- The five points the review checks (TypeScript: `VisitPoint`, `features/visits/points.ts`).
-- Adding a label is safe; renaming or removing one breaks the chain (a test pins the labels).
set local lock_timeout = '3s';

create type public.om_visit_point as enum ('motivo', 'trabajo', 'novedades', 'equipos', 'personas');

-- ─── What a file may be ──────────────────────────────────────────────────────

-- Whether a file's kind, type and extension say the same thing. The same table as the code's
-- (`features/visits/media.ts`: the one photo type a visit takes and the two audio ones): a photo is
-- image/jpeg and .jpg; a voice note is audio/webm (.webm) or audio/mp4 (.m4a): the two formats the
-- native app records (`features/visits/media.ts`).
-- Nothing else is a file of a visit. A photo recorded as a voice note, or a type that is not its
-- extension's, is how a file would get past the photo clean-up before it is posted, so neither the
-- function that records a file nor the table accepts one. A constraint is not a column.
create function public.om_media_consistent(p_kind public.media_kind, p_mime text, p_path text) returns boolean
language sql immutable
set search_path = ''
as $$
  select case p_kind
    when 'foto' then lower(btrim(split_part(p_mime, ';', 1))) = 'image/jpeg' and p_path ~* '\.jpg$'
    else (lower(btrim(split_part(p_mime, ';', 1))), lower(substring(p_path from '\.([a-z0-9]+)$')))
         in (('audio/webm', 'webm'), ('audio/mp4', 'm4a'))
  end
$$;

-- ─── Tables ──────────────────────────────────────────────────────────────────

-- The id is the phone's, so that a retry saves nothing twice. No position, whatever the kind.
create table public.om_visit_media (
  id uuid primary key,
  visit_id uuid not null references public.om_visits (id),
  kind public.media_kind not null,
  storage_path text not null unique
    check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$'),
  mime text not null check (char_length(mime) <= 80),
  check (public.om_media_consistent(kind, mime, storage_path)),
  -- What the server computed over the exact bytes it stored (a photo: after its metadata was
  -- stripped), so that a file swapped later in Storage is found.
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer not null check (byte_size > 0),
  duration_s integer check (duration_s between 0 and 180),
  captured_at timestamptz not null,
  client_captured_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visit_media_visit_idx on public.om_visit_media (visit_id);

-- What a voice note says, kept once so that it is paid for once.
create table public.om_media_transcripts (
  media_id uuid primary key references public.om_visit_media (id),
  transcript text not null check (char_length(transcript) <= 20000),
  saved_at timestamptz not null default now()
);

-- What the technician typed. Each save is a row; the last by `written_at` is the text.
create table public.om_visit_texts (
  id uuid primary key,
  visit_id uuid not null references public.om_visits (id),
  body text not null check (char_length(body) <= 4000),
  written_at timestamptz not null,
  -- What the phone said when it differs from `written_at` (its clock was off or ahead).
  client_written_at timestamptz,
  received_at timestamptz not null default now()
);
create index om_visit_texts_visit_written_idx on public.om_visit_texts (visit_id, written_at desc);

-- What Claude made of the report, each time it was read: added, never replaced. `extraction`
-- is the stored form of `VisitExtraction` (Spanish keys; `extractionJson` in
-- `features/visits/extraction.ts`) and is null when the review failed.
create table public.om_visit_reviews (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.om_visits (id),
  extraction jsonb check (extraction is null or (jsonb_typeof(extraction) = 'object' and pg_column_size(extraction) <= 32768)),
  covered public.om_visit_point[] not null default '{}',
  removed_items integer not null default 0 check (removed_items >= 0),
  reported_theft boolean not null default false,
  failed boolean not null default false,
  review_ms integer check (review_ms >= 0),
  created_at timestamptz not null default now(),
  check (failed = (extraction is null))
);
create index om_visit_reviews_visit_created_idx on public.om_visit_reviews (visit_id, created_at desc);

-- Which message of the farm's thread carries the visit, and which carry its files.
create table public.om_visit_posts (
  visit_id uuid primary key references public.om_visits (id),
  project_id uuid not null references public.projects (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now()
);
create index om_visit_posts_project_idx on public.om_visit_posts (project_id);

create table public.om_visit_media_posts (
  media_id uuid primary key references public.om_visit_media (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now()
);

-- ─── Who reads what ──────────────────────────────────────────────────────────

-- As the visit itself: its author, and whoever reads every visit (the office; the auditors
-- are part of it). Nobody else: not a leader, not a resident, not the robot, not anon.
-- Nobody writes directly: only the definer functions below do.
alter table public.om_visit_media enable row level security;
create policy om_visit_media_select on public.om_visit_media for select to authenticated
  using (exists (
    select 1 from public.om_visits v
    where v.id = visit_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

alter table public.om_media_transcripts enable row level security;
create policy om_media_transcripts_select on public.om_media_transcripts for select to authenticated
  using (exists (
    select 1 from public.om_visit_media m join public.om_visits v on v.id = m.visit_id
    where m.id = media_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

alter table public.om_visit_texts enable row level security;
create policy om_visit_texts_select on public.om_visit_texts for select to authenticated
  using (exists (
    select 1 from public.om_visits v
    where v.id = visit_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

alter table public.om_visit_reviews enable row level security;
create policy om_visit_reviews_select on public.om_visit_reviews for select to authenticated
  using (exists (
    select 1 from public.om_visits v
    where v.id = visit_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

alter table public.om_visit_posts enable row level security;
create policy om_visit_posts_select on public.om_visit_posts for select to authenticated
  using (exists (
    select 1 from public.om_visits v
    where v.id = visit_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

alter table public.om_visit_media_posts enable row level security;
create policy om_visit_media_posts_select on public.om_visit_media_posts for select to authenticated
  using (exists (
    select 1 from public.om_visit_media m join public.om_visits v on v.id = m.visit_id
    where m.id = media_id and (v.technician_id = auth.uid() or public.is_supervisor())
  ));

revoke all on public.om_visit_media, public.om_media_transcripts, public.om_visit_texts,
  public.om_visit_reviews, public.om_visit_posts, public.om_visit_media_posts from anon, authenticated;
-- What the phone only claims about its own clock is not for the office: the columns that
-- say it stay out of the grant (the visits migration does the same), and the auditors read
-- them through their own functions.
grant select (id, visit_id, kind, storage_path, mime, content_sha256, byte_size, duration_s, captured_at, received_at)
  on public.om_visit_media to authenticated;
grant select (id, visit_id, body, written_at, received_at) on public.om_visit_texts to authenticated;
grant select on public.om_media_transcripts, public.om_visit_reviews, public.om_visit_posts,
  public.om_visit_media_posts to authenticated;

-- ─── Nothing is changed or deleted ───────────────────────────────────────────

create trigger om_visit_media_immutable before update or delete on public.om_visit_media
  for each row execute function public.om_forbid_change();
create trigger om_visit_media_no_truncate before truncate on public.om_visit_media
  for each statement execute function public.om_forbid_change();
create trigger om_media_transcripts_immutable before update or delete on public.om_media_transcripts
  for each row execute function public.om_forbid_change();
create trigger om_media_transcripts_no_truncate before truncate on public.om_media_transcripts
  for each statement execute function public.om_forbid_change();
create trigger om_visit_texts_immutable before update or delete on public.om_visit_texts
  for each row execute function public.om_forbid_change();
create trigger om_visit_texts_no_truncate before truncate on public.om_visit_texts
  for each statement execute function public.om_forbid_change();
create trigger om_visit_reviews_immutable before update or delete on public.om_visit_reviews
  for each row execute function public.om_forbid_change();
create trigger om_visit_reviews_no_truncate before truncate on public.om_visit_reviews
  for each statement execute function public.om_forbid_change();
create trigger om_visit_posts_immutable before update or delete on public.om_visit_posts
  for each row execute function public.om_forbid_change();
create trigger om_visit_posts_no_truncate before truncate on public.om_visit_posts
  for each statement execute function public.om_forbid_change();
create trigger om_visit_media_posts_immutable before update or delete on public.om_visit_media_posts
  for each row execute function public.om_forbid_change();
create trigger om_visit_media_posts_no_truncate before truncate on public.om_visit_media_posts
  for each statement execute function public.om_forbid_change();

-- ─── The chain ───────────────────────────────────────────────────────────────

create trigger om_visit_media_chain after insert on public.om_visit_media
  for each row execute function public.om_ledger_append();
create trigger om_media_transcripts_chain after insert on public.om_media_transcripts
  for each row execute function public.om_ledger_append('media_id');
create trigger om_visit_texts_chain after insert on public.om_visit_texts
  for each row execute function public.om_ledger_append();
create trigger om_visit_reviews_chain after insert on public.om_visit_reviews
  for each row execute function public.om_ledger_append();

-- ─── Writing the report ──────────────────────────────────────────────────────

-- p_media: { id, visitId, kind, storagePath, mime, contentSha256, byteSize, durationS?,
-- capturedAt?, clientCapturedAt? }. The author, on a visit under 15 days old. The path must be
-- `<visitId>/<id>.<ext>`: the visit's own folder; the hash is 64 lowercase hex digits and the
-- size a whole number above zero (22023 if not). Repeatable: the same file again saves nothing
-- and says nothing about whose it is; but the same id of his own visit with ANOTHER hash is
-- 22023: a file is never overwritten, not even in the record. What is optional is stored empty
-- when it cannot be read. There is no key for a position, and none is read.
create function public.record_visit_media(p_media jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := public.report_clock();
  v_id uuid;
  v_visit uuid;
  v_kind public.media_kind;
  v_path text;
  v_mime text;
  v_hash text;
  v_size integer;
  v_duration integer;
  v_captured timestamptz;
  v_client timestamptz;
begin
  if jsonb_typeof(p_media) is distinct from 'object' then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;
  v_id := public.om_try_uuid(p_media ->> 'id');
  v_visit := public.om_try_uuid(p_media ->> 'visitId');
  if v_uid is null or v_visit is null or not public.can_write_visit(v_visit) then
    raise exception 'No puedes agregar archivos a esa visita.' using errcode = '42501';
  end if;

  select k into v_kind from unnest(enum_range(null::public.media_kind)) k where k::text = p_media ->> 'kind';
  v_path := case when jsonb_typeof(p_media -> 'storagePath') = 'string' then p_media ->> 'storagePath' end;
  v_mime := case when jsonb_typeof(p_media -> 'mime') = 'string' then p_media ->> 'mime' end;
  v_hash := case when jsonb_typeof(p_media -> 'contentSha256') = 'string' then p_media ->> 'contentSha256' end;
  v_size := case when jsonb_typeof(p_media -> 'byteSize') = 'number'
                      and (p_media ->> 'byteSize')::numeric between 1 and 2147483647
                      and (p_media ->> 'byteSize')::numeric = trunc((p_media ->> 'byteSize')::numeric)
                 then (p_media ->> 'byteSize')::numeric::integer end;
  if v_id is null or v_kind is null or v_mime is null or char_length(v_mime) > 80
     or v_path is null or v_path !~* ('^' || v_visit::text || '/' || v_id::text || '\.[a-z0-9]{2,5}$')
     or v_hash is null or v_hash !~ '^[0-9a-f]{64}$' or v_size is null then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;
  if not public.om_media_consistent(v_kind, v_mime, v_path) then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;
  -- The same file again is the same file: the record is never overwritten with another content.
  if exists (select 1 from public.om_visit_media m
             where m.id = v_id and m.visit_id = v_visit and m.content_sha256 <> v_hash) then
    raise exception 'Los datos del archivo no son válidos.' using errcode = '22023';
  end if;

  v_duration := case when v_kind = 'audio' and jsonb_typeof(p_media -> 'durationS') = 'number'
                          and (p_media ->> 'durationS')::numeric between 0 and 180
                     then round((p_media ->> 'durationS')::numeric)::integer end;
  v_captured := public.om_try_timestamptz(p_media ->> 'capturedAt');
  v_client := public.om_try_timestamptz(p_media ->> 'clientCapturedAt');
  -- No time, or one ahead of the server (a clock that is off), is the server's now, and the claim stays.
  if v_captured is null then
    v_captured := v_now;
  elsif v_captured > v_now + interval '10 minutes' then
    v_client := coalesce(v_client, v_captured);
    v_captured := v_now;
  end if;

  insert into public.om_visit_media (
    id, visit_id, kind, storage_path, mime, content_sha256, byte_size, duration_s, captured_at,
    client_captured_at, received_at
  ) values (
    v_id, v_visit, v_kind, lower(v_path), v_mime, v_hash, v_size, v_duration, v_captured,
    v_client, clock_timestamp()
  )
  on conflict do nothing;
end;
$$;

revoke execute on function public.record_visit_media(jsonb) from public, anon;
grant execute on function public.record_visit_media(jsonb) to authenticated;

-- What a voice note says, once. Written by the server (the reminders robot), never by the
-- technician's own token: the transcript is what the audio SAYS, which only the server heard. No
-- age limit: a review that ran late still keeps what it paid for. A second text for the same note
-- changes nothing. The note must exist (22023: a transcript of nothing is a bug, not a refusal).
create function public.save_visit_transcript(p_media_id uuid, p_transcript text) returns void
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
  select m.kind into v_kind from public.om_visit_media m where m.id = p_media_id;
  if not found then
    raise exception 'Ese archivo no existe.' using errcode = '22023';
  end if;
  if v_kind <> 'audio' or p_transcript is null then
    raise exception 'Solo un audio tiene transcripción.' using errcode = '22023';
  end if;

  insert into public.om_media_transcripts (media_id, transcript, saved_at)
  values (p_media_id, left(p_transcript, 20000), clock_timestamp())
  on conflict (media_id) do nothing;
end;
$$;

revoke execute on function public.save_visit_transcript(uuid, text) from public, anon;
grant execute on function public.save_visit_transcript(uuid, text) to authenticated;

-- What the technician typed: a row each time, the last by `written_at` is the text; an empty
-- body clears it. The author, on a visit under 15 days old. A time ahead of the server is
-- its now (the claim stays in `client_written_at`). The same id again saves nothing.
create function public.save_visit_text(
  p_visit_id uuid, p_text_id uuid, p_body text, p_written_at timestamptz, p_client_written_at timestamptz default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_written timestamptz;
  v_client timestamptz := p_client_written_at;
begin
  if auth.uid() is null or not public.can_write_visit(p_visit_id) then
    raise exception 'No puedes agregar texto a esa visita.' using errcode = '42501';
  end if;
  if p_text_id is null or p_body is null or char_length(p_body) > 4000 then
    raise exception 'El texto no es válido.' using errcode = '22023';
  end if;

  v_written := coalesce(p_written_at, v_now);
  if v_written > v_now + interval '10 minutes' then
    v_client := coalesce(v_client, v_written);
    v_written := v_now;
  end if;

  insert into public.om_visit_texts (id, visit_id, body, written_at, client_written_at, received_at)
  values (p_text_id, p_visit_id, p_body, v_written, v_client, clock_timestamp())
  on conflict (id) do nothing;
end;
$$;

revoke execute on function public.save_visit_text(uuid, uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.save_visit_text(uuid, uuid, text, timestamptz, timestamptz) to authenticated;

-- ─── The review ──────────────────────────────────────────────────────────────

-- A review is added, never replaced. Written by the server (the reminders robot) only: a
-- technician's own token is refused, so he cannot append a "clean" review after a real one. The
-- visit must exist and be under 15 days old (counted from its opening, as for the technician). What the
-- alerts need is counted from the JSON itself, which is the TypeScript `extractionJson`
-- (literals below: `EquipmentMove.REMOVED`, `FindingKind.THEFT`, `FindingKind.MISSING`).
-- A shape that is not the one expected counts as zero, never as an error. `created_at` is
-- the instant of the insert (not the transaction's), so two reviews always have an order.
create function public.apply_visit_review(
  p_visit_id uuid, p_extraction jsonb, p_covered public.om_visit_point[], p_review_ms integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed integer := 0;
  v_theft boolean := false;
  v_covered public.om_visit_point[];
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede agregar una revisión.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.om_visits v
    where v.id = p_visit_id and v.opened_at >= public.report_clock() - interval '15 days'
  ) then
    raise exception 'No puedes agregar una revisión a esa visita.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_extraction) is distinct from 'object' then
    raise exception 'Los datos de la revisión no son válidos.' using errcode = '22023';
  end if;

  if jsonb_typeof(p_extraction -> 'equipos') = 'array' then
    select count(*) into v_removed
    from jsonb_array_elements(p_extraction -> 'equipos') e
    where jsonb_typeof(e) = 'object' and e ->> 'movimiento' = 'retirado';
  end if;
  if jsonb_typeof(p_extraction -> 'novedades') = 'array' then
    select exists (
      select 1 from jsonb_array_elements(p_extraction -> 'novedades') n
      where jsonb_typeof(n) = 'object' and n ->> 'tipo' in ('robo', 'faltante')
    ) into v_theft;
  end if;

  -- Each point once, in the order of the type.
  select coalesce(array_agg(p order by p), '{}') into v_covered
  from (select distinct p from unnest(coalesce(p_covered, '{}')) p) d;

  insert into public.om_visit_reviews (visit_id, extraction, covered, removed_items, reported_theft, failed, review_ms, created_at)
  values (p_visit_id, p_extraction, v_covered, v_removed, v_theft, false, greatest(p_review_ms, 0), clock_timestamp());
end;
$$;

revoke execute on function public.apply_visit_review(uuid, jsonb, public.om_visit_point[], integer) from public, anon;
grant execute on function public.apply_visit_review(uuid, jsonb, public.om_visit_point[], integer) to authenticated;

-- A review that could not finish: counted and timed. Written by the server (the robot) only, with
-- no age limit. When the visit's latest review is already a failure of the last 10 minutes this
-- adds nothing: a phone that retries in a loop cannot grow the chain.
create function public.record_visit_review_failure(p_visit_id uuid, p_review_ms integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede agregar una revisión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.om_visits v where v.id = p_visit_id) then
    raise exception 'No puedes agregar una revisión a esa visita.' using errcode = '42501';
  end if;
  if exists (
    select 1 from (
      select r.failed, r.created_at from public.om_visit_reviews r
      where r.visit_id = p_visit_id order by r.created_at desc, r.id desc limit 1
    ) last where last.failed and last.created_at > clock_timestamp() - interval '10 minutes'
  ) then
    return;
  end if;

  insert into public.om_visit_reviews (visit_id, extraction, covered, failed, review_ms, created_at)
  values (p_visit_id, null, '{}', true, greatest(p_review_ms, 0), clock_timestamp());
end;
$$;

revoke execute on function public.record_visit_review_failure(uuid, integer) from public, anon;
grant execute on function public.record_visit_review_failure(uuid, integer) to authenticated;

-- ─── Reading the report ──────────────────────────────────────────────────────

-- One review as JSON, or null. Internal: used by the two readers below.
-- READERS OF REVIEWS, TAKE NOTE: `p_only_good` gives the latest review that did not fail, which is
-- for DISPLAY and for POSTING. An alert about theft or material (TOyM.7) must NOT read it: it reads
-- ANY review of the visit that did not fail (`reported_theft`, `removed_items` over all of them),
-- because a later voice note can retract what an earlier one said, and a retraction is not a
-- reason to stop looking.
create function public.om_review_json(p_visit_id uuid, p_only_good boolean) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'createdAt', r.created_at, 'failed', r.failed, 'extraction', r.extraction,
    'covered', to_jsonb(r.covered), 'removedItems', r.removed_items, 'reportedTheft', r.reported_theft)
  from public.om_visit_reviews r
  where r.visit_id = p_visit_id and (not p_only_good or not r.failed)
  order by r.created_at desc, r.id desc
  limit 1
$$;

revoke execute on function public.om_review_json(uuid, boolean) from public, anon, authenticated;

-- The visit's last text, as JSON; null when there is none or it was cleared.
create function public.om_text_json(p_visit_id uuid) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  -- `writtenAt` is the phone's (corrected) time; `receivedAt` is the server's, the one to compare
  -- with the server's times (a text typed offline arrives after the review that missed it).
  select jsonb_build_object('id', t.id, 'body', t.body, 'writtenAt', t.written_at, 'receivedAt', t.received_at)
  from (
    select x.* from public.om_visit_texts x where x.visit_id = p_visit_id
    order by x.written_at desc, x.received_at desc, x.id desc limit 1
  ) t
  where t.body <> ''
$$;

revoke execute on function public.om_text_json(uuid) from public, anon, authenticated;

-- The visit's files, with what each says and where it went, in the order they were taken.
create function public.om_media_json(p_visit_id uuid) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'kind', m.kind, 'storagePath', m.storage_path, 'mime', m.mime, 'durationS', m.duration_s,
    'contentSha256', m.content_sha256, 'byteSize', m.byte_size, 'capturedAt', m.captured_at,
    'receivedAt', m.received_at, 'transcript', t.transcript, 'transcriptSavedAt', t.saved_at,
    'postedMessageId', p.discord_message_id
  ) order by m.captured_at, m.id), '[]'::jsonb)
  from public.om_visit_media m
  left join public.om_media_transcripts t on t.media_id = m.id
  left join public.om_visit_media_posts p on p.media_id = m.id
  where m.visit_id = p_visit_id
$$;

revoke execute on function public.om_media_json(uuid) from public, anon, authenticated;

-- What the server needs to post the visit and to read it: the visit, its closing, the farm
-- (code, name, thread), the last review (and the last one that did not fail), the last
-- text, the files with their transcripts, and what already went out. The author's only.
create function public.visit_for_publish(p_visit_id uuid) returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'visit', jsonb_build_object('id', v.id, 'projectId', v.project_id, 'openedAt', v.opened_at,
      'technicianName', v.technician_name, 'receivedAt', v.received_at),
    'closing', (select jsonb_build_object('closedAt', c.closed_at, 'reason', c.reason)
                from public.om_visit_closings c where c.visit_id = v.id),
    'farm', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'discordThreadId', p.discord_thread_id),
    'review', public.om_review_json(v.id, false),
    'goodReview', public.om_review_json(v.id, true),
    'text', public.om_text_json(v.id),
    -- When the server last received ANY text of the visit, an empty one (a clearing) included: the
    -- text above is null when it was cleared, and a clearing after the last review is news too.
    'textsReceivedAt', (select max(t.received_at) from public.om_visit_texts t where t.visit_id = v.id),
    'media', public.om_media_json(v.id),
    'postedMessageId', (select o.discord_message_id from public.om_visit_posts o where o.visit_id = v.id)
  ) into v_result
  from public.om_visits v join public.projects p on p.id = v.project_id
  where v.id = p_visit_id and v.technician_id = auth.uid();

  if v_result is null then
    raise exception 'No puedes ver esa visita.' using errcode = '42501';
  end if;
  return v_result;
end;
$$;

revoke execute on function public.visit_for_publish(uuid) from public, anon;
grant execute on function public.visit_for_publish(uuid) to authenticated;

-- The same for a reader: its author, or whoever reads every visit; without the thread and
-- the ids of Discord, and with whether there is a report and whether it was posted.
create function public.visit_detail(p_visit_id uuid) returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'visit', jsonb_build_object('id', v.id, 'projectId', v.project_id, 'openedAt', v.opened_at,
      'technicianName', v.technician_name, 'receivedAt', v.received_at),
    'closing', (select jsonb_build_object('closedAt', c.closed_at, 'reason', c.reason)
                from public.om_visit_closings c where c.visit_id = v.id),
    'farm', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name),
    'review', public.om_review_json(v.id, false),
    'goodReview', public.om_review_json(v.id, true),
    'text', public.om_text_json(v.id),
    'media', (select coalesce(jsonb_agg(m - 'postedMessageId'), '[]'::jsonb) from jsonb_array_elements(public.om_media_json(v.id)) m),
    'hasReport', exists (select 1 from public.om_visit_media x where x.visit_id = v.id)
      or exists (select 1 from public.om_visit_texts x where x.visit_id = v.id and x.body <> ''),
    'published', exists (select 1 from public.om_visit_posts o where o.visit_id = v.id)
  ) into v_result
  from public.om_visits v join public.projects p on p.id = v.project_id
  where v.id = p_visit_id and (v.technician_id = auth.uid() or public.is_supervisor());

  if v_result is null then
    raise exception 'No puedes ver esa visita.' using errcode = '42501';
  end if;
  return v_result;
end;
$$;

revoke execute on function public.visit_detail(uuid) from public, anon;
grant execute on function public.visit_detail(uuid) to authenticated;

-- The visits of a span of days (Bogotá's days), newest first, one page at a time: the office
-- reads all, a technician his own, anyone else nothing. `motive`, `removed_items` and
-- `reported_theft` are those of the last review that did not fail: for DISPLAY. An alert reads
-- every review that did not fail (see `om_review_json`).
create function public.visits_between(p_from date, p_to date, p_limit integer, p_offset integer)
returns table (
  id uuid, project_id uuid, code text, name text, technician_name text, opened_at timestamptz,
  closed_at timestamptz, close_reason public.om_close_reason, has_report boolean, motive text,
  removed_items integer, reported_theft boolean, synced_late boolean, published boolean
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'No puedes ver visitas.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_limit is null or p_limit not between 1 and 100
     or p_offset is null or p_offset < 0 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;

  return query
  select v.id, v.project_id, p.code, p.name, v.technician_name, v.opened_at,
    c.closed_at, c.reason,
    exists (select 1 from public.om_visit_media m where m.visit_id = v.id)
      or exists (select 1 from public.om_visit_texts t where t.visit_id = v.id and t.body <> ''),
    r.extraction -> 'motivo' ->> 'tipo',
    coalesce(r.removed_items, 0),
    coalesce(r.reported_theft, false),
    v.received_at - v.opened_at > interval '1 hour',
    exists (select 1 from public.om_visit_posts o where o.visit_id = v.id)
  from public.om_visits v
  join public.projects p on p.id = v.project_id
  left join public.om_visit_closings c on c.visit_id = v.id
  left join lateral (
    select x.extraction, x.removed_items, x.reported_theft
    from public.om_visit_reviews x
    where x.visit_id = v.id and not x.failed
    order by x.created_at desc, x.id desc
    limit 1
  ) r on true
  where (v.technician_id = auth.uid() or public.is_supervisor())
    and v.opened_at >= (p_from::timestamp at time zone 'America/Bogota')
    and v.opened_at < ((p_to + 1)::timestamp at time zone 'America/Bogota')
  order by v.opened_at desc, v.id desc
  limit p_limit offset p_offset;
end;
$$;

revoke execute on function public.visits_between(date, date, integer, integer) from public, anon;
grant execute on function public.visits_between(date, date, integer, integer) to authenticated;

-- ─── Where it was posted ─────────────────────────────────────────────────────

-- The visit's message in the farm's thread: once, the first stays, and the stored id is
-- returned (a retry that posted twice learns which message is the visit's). Written by the
-- server (the robot) only, once the author was proven with his own token; the visit must exist.
create function public.record_visit_post(p_visit_id uuid, p_message_id text) returns text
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
  select v.project_id into v_project from public.om_visits v where v.id = p_visit_id;
  if not found then
    raise exception 'No puedes registrar esa publicación.' using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'El identificador del mensaje no es válido.' using errcode = '22023';
  end if;

  insert into public.om_visit_posts (visit_id, project_id, discord_message_id, posted_at)
  values (p_visit_id, v_project, p_message_id, clock_timestamp())
  on conflict (visit_id) do nothing;

  select o.discord_message_id into v_stored from public.om_visit_posts o where o.visit_id = p_visit_id;
  return v_stored;
end;
$$;

revoke execute on function public.record_visit_post(uuid, text) from public, anon;
grant execute on function public.record_visit_post(uuid, text) to authenticated;

-- These files went out in this message: once each, the first stays. Written by the server (the
-- robot) only. An id that is not a file is left out without a word.
create function public.record_visit_media_posts(p_media_ids uuid[], p_message_id text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el servidor puede registrar una publicación.' using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'El identificador del mensaje no es válido.' using errcode = '22023';
  end if;

  insert into public.om_visit_media_posts (media_id, discord_message_id, posted_at)
  select m.id, p_message_id, clock_timestamp()
  from public.om_visit_media m
  where m.id = any (coalesce(p_media_ids, '{}'))
  on conflict (media_id) do nothing;
end;
$$;

revoke execute on function public.record_visit_media_posts(uuid[], text) from public, anon;
grant execute on function public.record_visit_media_posts(uuid[], text) to authenticated;

-- ─── The server's service key ────────────────────────────────────────────────

-- It writes nothing of the report and runs none of the internals. (Where the role does not
-- exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.om_visit_media, public.om_media_transcripts,
      public.om_visit_texts, public.om_visit_reviews, public.om_visit_posts, public.om_visit_media_posts
      from service_role;
    revoke execute on function public.om_review_json(uuid, boolean) from service_role;
    revoke execute on function public.om_text_json(uuid) from service_role;
    revoke execute on function public.om_media_json(uuid) from service_role;
  end if;
end $$;
