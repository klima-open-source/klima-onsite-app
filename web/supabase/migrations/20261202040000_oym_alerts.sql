-- O&M alerts: questions for the auditors, never accusations; the daily sweep that closes what was left
-- open and publishes what nobody published; and the head of the record, checked and published where the
-- database cannot rewrite it.
--
-- AN ALERT IS A QUESTION, NEVER AN ACCUSATION. What the phone says about where it was is the phone's own
-- claim (weak evidence: a tampered phone can lie), so every rule here leans the innocent way:
--   * no high alert about a place from a single reading (OM_HIGH_MIN_AWAY_READINGS 2, OM_INDEPENDENT_FIX_MINUTES 2,
--     one of them DURING the visit, nothing near or on another farm, a confirmed point, no doubtful point);
--   * one usable `en_granja` reading is presence proven, and then no rule of place is evaluated for the visit;
--   * a mocked reading never counts as presence, nor confirms a point; `cerca` never raises anything by itself;
--   * a doubtful point (or one corrected after the visit) caps every place alert of that visit at `media`;
--   * the closing times `siguiente_visita` and `automatico` are upper bounds: they never make a visit long and
--     never put it into the night (its end is its last READING, labelled inferred: a text or a voice note can be
--     made anywhere, later), and night minutes up to an end not proven on the farm are at most `media`;
--   * the rules that read every reading of a visit are evaluated once the visit is complete (closed by him,
--     published AND its closing reading in; or OM_PLACE_SETTLE_HOURS 26 after its closing reached the server),
--     never with it open;
--   * visits to inactive farms raise no place alerts; test farms are evaluated and never published.
-- Nothing about alerts is ever shown to the technician or posted to a farm's thread, and nothing here refuses
-- or delays a visit, a reading, a report or a publish: evaluation is the robot's, after the fact.
--
-- `person_id` is whom an alert looks at (any role: today a technician, later anyone whose presence is recorded),
-- null for a fact of a farm; `occurred_at` is when the fact happened (the visit's opening, the point's setting, the
-- last visit of a doubtful point), `raised_at` when the database raised it.
--
-- WHO READS AND WRITES. The alerts, their posts, their reviews and the daily posts are read only by the
-- auditors (`is_auditor()`: at most three people, a supervisor role with `app_metadata.auditor = true`). The
-- office without the flag, the leaders, the technicians, the residents, the robot and `anon` read none: a
-- technician querying the table gets the same empty answer whether or not an alert about him exists, and
-- every function here refuses him with the same words whatever exists. The reminders robot raises alerts,
-- records where it posted them, closes the visits left open and publishes the unpublished ones, through the
-- functions below that check `is_reminder_bot()` first; it reads no report content beyond what a rule needs
-- (the rules read the reviews' columns inside the database), except the text it publishes, as the
-- technician's own publish would. Auditors review an alert with `review_om_alert`. Nobody writes a table
-- directly.
--
-- THE RECORD. `om_alerts` and `om_alert_reviews` are chained into `om_ledger` by the generic trigger, like the
-- visits, and are append-only for everyone. `om_alert_posts` and `om_daily_posts` are append-only but NOT
-- chained (the server's bookkeeping of where something went, like `om_visit_posts`), and so is
-- `om_thread_refusals` (a farm thread that refused the bot: its unpublished visits wait a backoff, and auditors see
-- it). `om_post_claims` is the only table here that changes: a claim taken before posting, given back only when the
-- post itself fails, and holding the message once posted, so that two runs (a request and the sweep) never post the
-- same thing twice (the reminders' pattern, `reminder_claims`).
--
-- A SEVERITY ESCALATES BY ADDING A ROW, NEVER BY CHANGING ONE. An alert is unique per rule, subject AND
-- severity: a later evaluation that knows more (the report said it was not an emergency; another reading
-- arrived) adds the higher row, and the alert's severity is the highest of its rows. A lower one is never
-- added after a higher one, and nothing is ever lowered or removed.
--
-- THE COLUMNS OF A CHAINED TABLE NEVER CHANGE AFTER THE FIRST APPLY (see the visits migration's header):
-- `om_alerts` and `om_alert_reviews` are pinned by a test, and so are the labels of the three enums. The rules
-- that come later (visitors, TOyM.V4; presence, TOyM.18; face, TOyM.21) add values to `om_alert_rule` in the
-- migration that brings their consumer; `om_alerts.visitor_report_id` is here from the first apply for them.
--
-- LOCK ORDER (the visits migration's): the per-technician lock first (`om_visits:<uid>`), then every read, then
-- the inserts. Only the sweep takes per-technician locks, all of them, in one order, before its one insert. The
-- functions that RAISE alerts (`evaluate_visit_alerts`, `evaluate_farm_alerts`) take one lock of their own
-- (`om_alerts`) before anything else and no other after it: two evaluations never run at once, so neither can
-- wait on the other's uncommitted alert (same rule, subject and severity) while holding the ledger lock it needs.
-- Nothing that holds the ledger lock ever asks for `om_alerts`, so the two locks never cross.
--
-- Additive only: no existing function changes its signature or its body, no existing table is altered.
-- Locks on existing tables, held UNTIL THE MIGRATION COMMITS (run it in its own short transaction:
-- `begin; set local lock_timeout = '3s'; ...; commit;`):
--   * `om_visits`, `projects`, `auth.users`, `om_visitor_reports`: SHARE ROW EXCLUSIVE while the foreign keys of
--     the new tables are created (reads go on; writes wait for the moment).
--   * `om_visit_closings`: SHARE while its new index on `received_at` is built (the sweep and the publisher
--     look closings up by when they reached the server). An index is not a column: the chain is untouched.
--   * `om_farm_points`: SHARE ROW EXCLUSIVE while a BEFORE INSERT trigger is added that stores a reason trimmed of
--     surrounding blanks (padding could otherwise break the alert that a change of point raises; one over 300 characters
--     is still refused by its check). The row is hashed as stored, so the chain is untouched.
--   * Nothing is rewritten or locked ACCESS EXCLUSIVE.
-- Run after `20261202035000_oym_visitors` (the foreign key to `om_visitor_reports`).
--
-- Constants (named here and in the functions that use them; pinned at their edges by `access.sql`):
--   OM_REPORT_GRACE_HOURS 2          sin_reporte, counted from when the closing REACHED THE SERVER
--   OM_REPEAT_COUNT 2 · OM_REPEAT_DAYS 14   two more of the same rule before it, in 14 days: one step up
--   OM_AUTO_CLOSE_HOURS 12 · OM_LONG_VISIT_HOURS 8
--   OM_HIGH_MIN_AWAY_READINGS 2 · OM_INDEPENDENT_FIX_MINUTES 2
--   OM_POINT_CONFIRM_DAYS 180        Solarverso's point confirmed by an `en_granja` in that span
--   OM_DOUBTFUL_POINT_VISITS 3 · OM_DOUBTFUL_POINT_TECHNICIANS 2 · OM_DOUBTFUL_POINT_DAYS 30
--   OM_NIGHT_FROM_HOUR 20 · OM_NIGHT_UNTIL_HOUR 5 · OM_NIGHT_MIN_MINUTES 30   (Bogotá)
--   OM_WORK_FROM_HOUR 6 · OM_WORK_UNTIL_HOUR 18, Monday to Saturday (Bogotá)
--   OM_CLOCK_ALERT_MINUTES 10 · OM_LATE_ALERT_HOURS 24
--   OM_PLACE_SETTLE_HOURS 26         place rules of a visit nobody published, after its closing arrived
--   OM_PUBLISH_GRACE_HOURS 1 · OM_OPEN_DAYS 15   what the sweep publishes: closed over an hour ago, under 15 days
--   OM_SWEEP_LOOKBACK_DAYS 7         closings the sweep evaluates again (= OM_ALERT_POST_DAYS: a missed run loses nothing)
--   OM_SWEEP_MAX_TECHNICIANS 200     technicians whose stale visits one run closes
--   OM_POINT_CHANGE_DAYS 15          corrections of a point the sweep looks at
--   OM_ALERT_POST_DAYS 7             an alert not posted in a week is left to Integridad
--   OM_CLAIM_MINUTES 15              a claim nobody gave back is taken over after that (with its message, if posted)
--   OM_THREAD_RETRY_MAX_DAYS 8       a thread that refused the bot is tried again after 1, 2, 4, then every 8 days

-- ─── Types ───────────────────────────────────────────────────────────────────

-- The rules (TypeScript: `AlertRule`, `features/visits/alerts.ts`). Adding a label is safe (later migrations
-- do); renaming or removing one breaks the chain (a test pins the labels).
set local lock_timeout = '3s';

create type public.om_alert_rule as enum (
  'sin_reporte', 'sin_cerrar', 'fuera_de_la_granja', 'en_otra_granja', 'sin_ubicacion', 'granja_sin_punto',
  'ubicacion_simulada', 'reloj_corrido', 'fuera_de_horario', 'enviada_tarde', 'visita_larga',
  'material_retirado', 'robo_reportado', 'fuera_de_su_zona', 'punto_cambiado', 'punto_dudoso');
-- In order, lowest first: `max()` and `>=` compare severities (TypeScript: `AlertSeverity`).
create type public.om_alert_severity as enum ('baja', 'media', 'alta');
-- What an auditor concludes (TypeScript: `AlertVerdict`, TOyM.8).
create type public.om_alert_verdict as enum ('justificada', 'sospechosa', 'falsa_alarma');
-- What the sweep posts once a day to the private channel.
create type public.om_daily_post_kind as enum ('resumen', 'registro');

-- ─── Tables ──────────────────────────────────────────────────────────────────

-- One row per rule, subject and severity. `subject_id` is the visit; the farm (`granja_sin_punto`); the point
-- (`punto_cambiado`, and `punto_dudoso`: the corrected point, or the farm when it is Solarverso's); later an
-- arrival or a visitor report. `person_id` only when the rule looks at a person's conduct: a theft reported, a
-- farm or a point are facts of the farm, and name nobody. `occurred_at` is when the fact happened (corrected
-- times, never an arrival at the server). `detail` holds the facts that made the rule fire (counts, minutes,
-- flags, a farm's code): never a coordinate, a distance or an accuracy (none exists), and no free text from a
-- report (an admin's reason for moving a point, trimmed and cut, is the one text).
create table public.om_alerts (
  id uuid primary key default gen_random_uuid(),
  rule public.om_alert_rule not null,
  severity public.om_alert_severity not null,
  subject_id uuid not null,
  visit_id uuid references public.om_visits (id),
  project_id uuid references public.projects (id),
  person_id uuid references auth.users (id),
  visitor_report_id uuid references public.om_visitor_reports (id),
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 4096),
  occurred_at timestamptz not null,
  raised_at timestamptz not null default now(),
  unique (rule, subject_id, severity)
);
create index om_alerts_raised_idx on public.om_alerts (raised_at desc);
create index om_alerts_visit_idx on public.om_alerts (visit_id);
create index om_alerts_project_idx on public.om_alerts (project_id);
create index om_alerts_person_raised_idx on public.om_alerts (person_id, raised_at desc);
create index om_alerts_visitor_report_idx on public.om_alerts (visitor_report_id);
create index om_alerts_subject_idx on public.om_alerts (subject_id);

-- Which message of the private channel carries the alert: once, the first stays.
create table public.om_alert_posts (
  alert_id uuid primary key references public.om_alerts (id),
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  posted_at timestamptz not null default now()
);

-- What an auditor concluded, with a note and her name: added, never replaced (the last one counts).
create table public.om_alert_reviews (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.om_alerts (id),
  verdict public.om_alert_verdict not null,
  note text not null check (char_length(btrim(note, E' \t\n\r')) between 3 and 1000),
  reviewed_by uuid not null references auth.users (id),
  reviewed_by_name text not null check (char_length(reviewed_by_name) between 1 and 120),
  reviewed_at timestamptz not null default now()
);
create index om_alert_reviews_alert_reviewed_idx on public.om_alert_reviews (alert_id, reviewed_at desc);
create index om_alert_reviews_reviewed_by_idx on public.om_alert_reviews (reviewed_by);

-- The day's summary and the day's head of the record, once a day each (a Bogotá day). A head row holds the
-- link it published (`ledger_ok`), or says the check failed (`ledger_ok = false`, no link): the next day's
-- check starts again from the last head that was published as whole.
create table public.om_daily_posts (
  day date not null,
  kind public.om_daily_post_kind not null,
  discord_message_id text not null check (discord_message_id ~ '^[0-9]+$'),
  ledger_seq bigint check (ledger_seq > 0),
  ledger_hash text check (ledger_hash ~ '^[0-9a-f]{64}$'),
  ledger_ok boolean,
  posted_at timestamptz not null default now(),
  primary key (day, kind),
  check ((ledger_seq is null) = (ledger_hash is null)),
  check ((kind = 'registro') = (ledger_ok is not null)),
  check (ledger_seq is null or ledger_ok)
);

-- Claims taken before posting (`om-alert:<id>`, `om-resumen:<day>`, `om-registro:<day>`). Bookkeeping, not
-- evidence: a claim is given back (deleted) when its post fails, and taken over when it is older than
-- OM_CLAIM_MINUTES (15): a run that died between claiming and posting does not hold it forever.
-- `message_id`: the message, once posted and before it is recorded, so that a run that died there hands the next one
-- a message to record, never a key to post again.
create table public.om_post_claims (
  key text primary key check (key ~ '^om-(alert:[0-9a-f-]{36}|resumen:[0-9]{4}-[0-9]{2}-[0-9]{2}|registro:[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
  message_id text check (message_id ~ '^[0-9]+$'),
  claimed_at timestamptz not null default now()
);

-- A farm's thread that refused the bot (Discord's status and code), each time: the sweep stops offering that farm's
-- unpublished visits for a backoff (1, 2, 4, then every OM_THREAD_RETRY_MAX_DAYS 8 days by the refusals of that same
-- thread), and a new thread starts afresh. Bookkeeping: append-only, not chained; auditors read it.
create table public.om_thread_refusals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  thread_id text not null check (thread_id ~ '^[0-9]+$'),
  status integer,
  code integer,
  refused_at timestamptz not null default now()
);
create index om_thread_refusals_project_idx on public.om_thread_refusals (project_id, thread_id, refused_at desc);

-- The sweep and the publisher look closings up by when they reached the server.
create index om_visit_closings_received_idx on public.om_visit_closings (received_at);

-- ─── Who reads what ──────────────────────────────────────────────────────────

alter table public.om_alerts enable row level security;
create policy om_alerts_select on public.om_alerts for select to authenticated using (public.is_auditor());
alter table public.om_alert_posts enable row level security;
create policy om_alert_posts_select on public.om_alert_posts for select to authenticated using (public.is_auditor());
alter table public.om_alert_reviews enable row level security;
create policy om_alert_reviews_select on public.om_alert_reviews for select to authenticated using (public.is_auditor());
alter table public.om_daily_posts enable row level security;
create policy om_daily_posts_select on public.om_daily_posts for select to authenticated using (public.is_auditor());
alter table public.om_thread_refusals enable row level security;
create policy om_thread_refusals_select on public.om_thread_refusals for select to authenticated using (public.is_auditor());
-- No policy and no grant: only the robot's functions touch it.
alter table public.om_post_claims enable row level security;

revoke all on public.om_alerts, public.om_alert_posts, public.om_alert_reviews, public.om_daily_posts,
  public.om_post_claims, public.om_thread_refusals from anon;
revoke insert, update, delete, truncate on public.om_alerts, public.om_alert_posts, public.om_alert_reviews,
  public.om_daily_posts, public.om_thread_refusals from authenticated;
revoke all on public.om_post_claims from authenticated;

-- ─── Nothing is changed or deleted ───────────────────────────────────────────

create trigger om_alerts_immutable before update or delete on public.om_alerts
  for each row execute function public.om_forbid_change();
create trigger om_alerts_no_truncate before truncate on public.om_alerts
  for each statement execute function public.om_forbid_change();
create trigger om_alert_posts_immutable before update or delete on public.om_alert_posts
  for each row execute function public.om_forbid_change();
create trigger om_alert_posts_no_truncate before truncate on public.om_alert_posts
  for each statement execute function public.om_forbid_change();
create trigger om_alert_reviews_immutable before update or delete on public.om_alert_reviews
  for each row execute function public.om_forbid_change();
create trigger om_alert_reviews_no_truncate before truncate on public.om_alert_reviews
  for each statement execute function public.om_forbid_change();
create trigger om_daily_posts_immutable before update or delete on public.om_daily_posts
  for each row execute function public.om_forbid_change();
create trigger om_daily_posts_no_truncate before truncate on public.om_daily_posts
  for each statement execute function public.om_forbid_change();
create trigger om_thread_refusals_immutable before update or delete on public.om_thread_refusals
  for each row execute function public.om_forbid_change();
create trigger om_thread_refusals_no_truncate before truncate on public.om_thread_refusals
  for each statement execute function public.om_forbid_change();

-- A point's reason is stored trimmed: padding must never make the alert of a change of point too large to raise (an
-- insider moving a point is what `punto_cambiado` is for). Trimming is all it does: a reason longer than the 300
-- characters its check allows is still refused, as before, never cut silently.
create function public.om_trim_point_reason() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.reason := btrim(new.reason, E' \t\n\r');
  return new;
end;
$$;

revoke execute on function public.om_trim_point_reason() from public, anon, authenticated;

create trigger om_farm_points_trim_reason before insert on public.om_farm_points
  for each row execute function public.om_trim_point_reason();

-- ─── The chain ───────────────────────────────────────────────────────────────

create trigger om_alerts_chain after insert on public.om_alerts
  for each row execute function public.om_ledger_append();
create trigger om_alert_reviews_chain after insert on public.om_alert_reviews
  for each row execute function public.om_ledger_append();

-- ─── The rules, pure (one source of truth each; table-tested in `access.sql`) ──

-- `fuera_de_la_granja`, for a visit with no presence proven: `baja` with one usable `fuera`; `media` with two or
-- more; `alta` ONLY with two or more taken at least OM_INDEPENDENT_FIX_MINUTES (2) apart, at least one of them
-- DURING the visit, no usable `cerca` nor `otra_granja`, a confirmed point and no doubt about it. A doubt not
-- known is a doubt.
create function public.om_place_severity(
  p_away integer, p_away_span_minutes numeric, p_away_during integer, p_near integer, p_other integer,
  p_point_confirmed boolean, p_point_doubtful boolean
) returns public.om_alert_severity
language sql immutable
set search_path = ''
as $$
  select (case
    when coalesce(p_away, 0) < 1 then null
    when p_away >= 2 and coalesce(p_away_span_minutes, 0) >= 2 and coalesce(p_away_during, 0) >= 1
         and coalesce(p_near, 0) = 0 and coalesce(p_other, 0) = 0
         and coalesce(p_point_confirmed, false) and not coalesce(p_point_doubtful, true) then 'alta'
    when p_away >= 2 then 'media'
    else 'baja'
  end)::public.om_alert_severity
$$;

-- `en_otra_granja`: `media` when a reading named a farm of ANOTHER terrain; `baja` when every farm named shares
-- the visit's terrain (`site_group`: choosing the one next door), or the farm it named is not one the server
-- knows (an old catalog). Never `alta`.
create function public.om_other_farm_severity(p_elsewhere integer, p_same_terrain integer, p_unknown integer)
returns public.om_alert_severity
language sql immutable
set search_path = ''
as $$
  select (case
    when coalesce(p_elsewhere, 0) > 0 then 'media'
    when coalesce(p_same_terrain, 0) > 0 or coalesce(p_unknown, 0) > 0 then 'baja'
  end)::public.om_alert_severity
$$;

-- `ubicacion_simulada`: `media` with one mocked reading (some GNSS receivers use the mock provider), `alta` with
-- two or more in the same visit.
create function public.om_mocked_severity(p_mocked integer) returns public.om_alert_severity
language sql immutable
set search_path = ''
as $$
  select (case when coalesce(p_mocked, 0) >= 2 then 'alta' when coalesce(p_mocked, 0) = 1 then 'media' end)::public.om_alert_severity
$$;

-- `reloj_corrido`: a phone time more than OM_CLOCK_ALERT_MINUTES (10) from the corrected one (`desfase`), or a
-- jump between two readings of the same boot (`salto`: the time moved by hand), is `media`; a clock set by hand
-- alone (`hora_manual`) is `baja`.
create function public.om_clock_rule(
  p_skew_minutes numeric, p_jump_minutes numeric, p_manual boolean,
  out severity public.om_alert_severity, out reason text
)
language sql immutable
set search_path = ''
as $$
  select
    (case when coalesce(p_skew_minutes, 0) > 10 or coalesce(p_jump_minutes, 0) > 10 then 'media'
          when coalesce(p_manual, false) then 'baja' end)::public.om_alert_severity,
    case when coalesce(p_skew_minutes, 0) > 10 then 'desfase'
         when coalesce(p_jump_minutes, 0) > 10 then 'salto'
         when coalesce(p_manual, false) then 'hora_manual' end
$$;

-- `fuera_de_horario`: opened at night (20:00–5:00, Bogotá), or OM_NIGHT_MIN_MINUTES (30) or more of it at night,
-- is `alta` — `media` when the report gives an urgent motive (`p_excused`: an emergency or a corrective call-out),
-- and `media` too while that is not known yet (null: the report was not read). Night minutes up to an end NOT
-- PROVEN ON THE FARM (`p_end_unproven`: an inferred end, or a closing whose own reading was not `en_granja`) are at
-- most `media`; opening at night stays `alta`. Less than 30 minutes of night, Sunday, or 5–6 / 18–20 is `baja`.
create function public.om_hours_severity(
  p_opened_at_night boolean, p_night_minutes integer, p_outside_workday boolean, p_excused boolean, p_end_unproven boolean
) returns public.om_alert_severity
language sql immutable
set search_path = ''
as $$
  select (case
    when coalesce(p_opened_at_night, false) then
      case when p_excused is false then 'alta' else 'media' end
    when coalesce(p_night_minutes, 0) >= 30 then
      case when p_excused is false and p_end_unproven is false then 'alta' else 'media' end
    when coalesce(p_night_minutes, 0) > 0 or coalesce(p_outside_workday, false) then 'baja'
  end)::public.om_alert_severity
$$;

-- A pattern raises the severity one step: OM_REPEAT_COUNT (2) more of the same rule for the same technician in
-- the OM_REPEAT_DAYS (14) before (`sin_reporte`: the third is `alta`; `sin_cerrar`: the third is `media`).
create function public.om_repeat_severity(p_base public.om_alert_severity, p_others integer)
returns public.om_alert_severity
language sql immutable
set search_path = ''
as $$
  select case
    when p_base is null then null
    when coalesce(p_others, 0) >= 2 then (case p_base when 'baja' then 'media' else 'alta' end)::public.om_alert_severity
    else p_base
  end
$$;

-- Whether a moment is night in Bogotá: OM_NIGHT_FROM_HOUR (20) to OM_NIGHT_UNTIL_HOUR (5). The three time helpers
-- are `stable`, not `immutable`: they lean on the time zone data.
create function public.om_at_night(p_at timestamptz) returns boolean
language sql stable
set search_path = ''
as $$
  select extract(hour from p_at at time zone 'America/Bogota') >= 20
      or extract(hour from p_at at time zone 'America/Bogota') < 5
$$;

-- Whole minutes of [p_from, p_to] that fall at night in Bogotá.
create function public.om_night_minutes(p_from timestamptz, p_to timestamptz) returns integer
language sql stable
set search_path = ''
as $$
  select coalesce(floor(sum(extract(epoch from greatest(interval '0',
           least(p_to, n.night_end) - greatest(p_from, n.night_start)))) / 60), 0)::integer
  from (
    select (g.d + interval '20 hours') at time zone 'America/Bogota' as night_start,
           (g.d + interval '29 hours') at time zone 'America/Bogota' as night_end
    from generate_series(
      ((p_from at time zone 'America/Bogota')::date - 1)::timestamp,
      ((p_to at time zone 'America/Bogota')::date)::timestamp,
      interval '1 day') as g(d)
  ) n
  where p_to > p_from
$$;

-- Whether [p_from, p_to] (an instant when they are equal) leaves the working day by a minute or more: Monday to
-- Saturday, OM_WORK_FROM_HOUR (6) to OM_WORK_UNTIL_HOUR (18), Bogotá.
create function public.om_outside_workday(p_from timestamptz, p_to timestamptz) returns boolean
language sql stable
set search_path = ''
as $$
  select case
    when p_to is null or p_to <= p_from then not (
      extract(isodow from p_from at time zone 'America/Bogota') between 1 and 6
      and (p_from at time zone 'America/Bogota')::time >= time '06:00'
      and (p_from at time zone 'America/Bogota')::time < time '18:00')
    else extract(epoch from (p_to - p_from)) - coalesce((
      select sum(extract(epoch from greatest(interval '0', least(p_to, w.work_end) - greatest(p_from, w.work_start))))
      from (
        select (g.d + interval '6 hours') at time zone 'America/Bogota' as work_start,
               (g.d + interval '18 hours') at time zone 'America/Bogota' as work_end
        from generate_series(
          ((p_from at time zone 'America/Bogota')::date)::timestamp,
          ((p_to at time zone 'America/Bogota')::date)::timestamp,
          interval '1 day') as g(d)
        where extract(isodow from g.d) between 1 and 6
      ) w), 0) >= 60
  end
$$;

revoke execute on function public.om_place_severity(integer, numeric, integer, integer, integer, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.om_other_farm_severity(integer, integer, integer) from public, anon, authenticated;
revoke execute on function public.om_mocked_severity(integer) from public, anon, authenticated;
revoke execute on function public.om_clock_rule(numeric, numeric, boolean) from public, anon, authenticated;
revoke execute on function public.om_hours_severity(boolean, integer, boolean, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.om_repeat_severity(public.om_alert_severity, integer) from public, anon, authenticated;
revoke execute on function public.om_at_night(timestamptz) from public, anon, authenticated;
revoke execute on function public.om_night_minutes(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.om_outside_workday(timestamptz, timestamptz) from public, anon, authenticated;

-- ─── What the rules read (internal) ──────────────────────────────────────────

-- The point a farm's readings were judged against at a moment, as far as the record knows: the last correction
-- made by then (its id is the subject of a doubtful point) or, without one, Solarverso's site (the farm's id is
-- the subject; its radius OM_DEFAULT_RADIUS_M, 300); no row when the farm had neither. `until` is when the next
-- correction came (null while it is still the point). Solarverso's own history is not kept: its site is the one
-- it has now.
create function public.om_point_at(p_project_id uuid, p_at timestamptz)
returns table (subject_id uuid, point_id uuid, set_at timestamptz, until timestamptz, radius_m integer, set_by_name text)
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(c.id, p.id), c.id, c.set_at,
    (select min(n.set_at) from public.om_farm_points n
     where n.project_id = p.id and n.set_at > coalesce(c.set_at, '-infinity'::timestamptz)),
    coalesce(c.radius_m, 300), c.set_by_name
  from public.projects p
  left join lateral (
    select f.id, f.set_at, f.radius_m, f.set_by_name
    from public.om_farm_points f
    where f.project_id = p.id and f.set_at <= p_at
    order by f.set_at desc, f.id desc
    limit 1
  ) c on true
  where p.id = p_project_id
    and (c.id is not null or (p.site_latitude is not null and p.site_longitude is not null
                              and not (p.site_latitude = 0 and p.site_longitude = 0)))
$$;

-- What in a visit's readings hints that the phone judged with an old catalog, or was tampered with: «the farm
-- has no point» said of a farm that had a corrected point by then; a radius other than the one the NAMED farm
-- had then (the visit's farm for `en_granja` and `fuera`; the other farm when one is named). A reading whose
-- other farm the server dropped, and a `cerca` that names none, are skipped: the two cannot be told apart.
-- Hints for the auditors, never an alert by themselves.
create function public.om_fix_hints(p_visit_id uuid)
returns table (fix_id uuid, radius_differs boolean, claimed_no_point boolean)
language sql stable
security definer
set search_path = ''
as $$
  select f.id,
    coalesce(f.radius_m <> e.radius_m, false),
    f.place = 'granja_sin_punto' and exists (
      select 1 from public.om_farm_points c where c.project_id = v.project_id and c.set_at <= f.captured_at)
  from public.om_visit_fixes f
  join public.om_visits v on v.id = f.visit_id
  left join lateral public.om_point_at(
    case when f.other_project_id is not null then f.other_project_id
         when f.place in ('en_granja', 'fuera') then v.project_id end,
    f.captured_at) e on f.radius_m is not null
  where f.visit_id = p_visit_id
$$;

-- Raises an alert unless the same rule and subject already has one at this severity or above: a severity only
-- ever goes up, by a new row. The id of the new row, or null when nothing was added. A row its table refuses (a
-- detail too large) is left out with a warning, never aborting the evaluation it is part of: the other alerts of
-- the visit, or of the farm pass, are still raised.
create function public.om_raise_alert(
  p_rule public.om_alert_rule, p_severity public.om_alert_severity, p_subject uuid, p_visit uuid,
  p_project uuid, p_person uuid, p_occurred_at timestamptz, p_detail jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_severity is null or p_subject is null then
    return null;
  end if;
  if exists (select 1 from public.om_alerts a
             where a.rule = p_rule and a.subject_id = p_subject and a.severity >= p_severity) then
    return null;
  end if;
  begin
    insert into public.om_alerts (rule, severity, subject_id, visit_id, project_id, person_id, detail, occurred_at, raised_at)
    values (p_rule, p_severity, p_subject, p_visit, p_project, p_person, coalesce(p_detail, '{}'::jsonb),
            coalesce(p_occurred_at, public.report_clock()), public.report_clock())
    on conflict (rule, subject_id, severity) do nothing
    returning id into v_id;
  exception when check_violation then
    raise warning 'alert % of subject % left out: %', p_rule, p_subject, sqlerrm;
    return null;
  end;
  return v_id;
end;
$$;

-- Whether a doubtful point is open: it was flagged, and the last review of it is not «falsa alarma» (an auditor
-- who checked the point and found it right lifts the cap).
create function public.om_doubtful_point_open(p_subject uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.om_alerts a where a.rule = 'punto_dudoso' and a.subject_id = p_subject)
    and coalesce((
      select r.verdict <> 'falsa_alarma'
      from public.om_alert_reviews r
      join public.om_alerts a on a.id = r.alert_id
      where a.rule = 'punto_dudoso' and a.subject_id = p_subject
      order by r.reviewed_at desc, r.id desc
      limit 1), true)
$$;

-- `punto_dudoso` for a farm's point now: in the last OM_DOUBTFUL_POINT_DAYS (30), and since that point was set,
-- OM_DOUBTFUL_POINT_VISITS (3) or more closed visits of OM_DOUBTFUL_POINT_TECHNICIANS (2) or more technicians,
-- each with a usable `fuera` or `cerca` and no usable `en_granja`. It looks at no person. Once per point: a new
-- point is a new subject. Inactive farms and farms with no point: nothing.
create function public.om_check_doubtful_point(p_project_id uuid, p_visit_id uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_point record;
  v_visits integer;
  v_technicians integer;
  v_last timestamptz;
begin
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.active) then
    return null;
  end if;
  select * into v_point from public.om_point_at(p_project_id, 'infinity'::timestamptz);
  if not found then
    return null;
  end if;

  select count(*), count(distinct q.technician_id), max(q.opened_at) into v_visits, v_technicians, v_last
  from public.om_visits q
  join public.om_visit_closings qc on qc.visit_id = q.id
  where q.project_id = p_project_id
    and q.opened_at >= greatest(v_now - interval '30 days', coalesce(v_point.set_at, '-infinity'::timestamptz))
    and exists (select 1 from public.om_visit_fixes x
                where x.visit_id = q.id and x.status = 'ok' and x.mocked is not true and x.place in ('fuera', 'cerca'))
    and not exists (select 1 from public.om_visit_fixes x
                    where x.visit_id = q.id and x.status = 'ok' and x.mocked is not true and x.place = 'en_granja');

  if v_visits >= 3 and v_technicians >= 2 then
    return public.om_raise_alert('punto_dudoso', 'media', v_point.subject_id, p_visit_id, p_project_id, null, v_last,
      jsonb_build_object('visits', v_visits, 'technicians', v_technicians));
  end if;
  return null;
end;
$$;

-- ─── Evaluating a visit ──────────────────────────────────────────────────────

-- Every rule of A.3 that a visit can raise, with what is known now. With the visit still OPEN, only the rules of
-- its opening: `fuera_de_su_zona`, `reloj_corrido` of the opening, and `fuera_de_horario` of the opening (at most
-- `media`: whether it was an emergency is not known yet). CLOSED, the rest, each with its own gate (the rules
-- that read all the readings only once the visit is complete). Re-running it adds only what is new or higher.
-- Every alert of a visit happened when the visit opened (`occurred_at`). Internal: `evaluate_visit_alerts` (the
-- robot) calls it.
create function public.om_evaluate_visit(p_visit_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v record;
  r record;
  v_point record;
  v_clock record;
  v_settled boolean;
  v_presence boolean;
  v_has_point_now boolean;
  v_confirmed boolean := false;
  v_doubtful boolean := false;
  v_radius_hints integer := 0;
  v_claimed_no_point integer := 0;
  v_skew numeric;
  v_jump numeric := 0;
  v_end timestamptz;
  v_end_unproven boolean;
  v_night integer;
  v_excused boolean;
  v_reviewed boolean;
  v_has_report boolean;
  v_others integer;
  v_removed integer;
  v_other_code text;
  v_severity public.om_alert_severity;
begin
  select vi.id, vi.technician_id, vi.project_id, vi.opened_at, vi.client_opened_at, vi.received_at, vi.in_my_regions,
    p.active, p.site_group,
    c.closed_at, c.client_closed_at, c.reason, c.received_at as closing_received_at,
    exists (select 1 from public.om_visit_posts o where o.visit_id = vi.id) as published
  into v
  from public.om_visits vi
  join public.projects p on p.id = vi.project_id
  left join public.om_visit_closings c on c.visit_id = vi.id
  where vi.id = p_visit_id;
  if not found then
    return;
  end if;

  -- `fuera_de_su_zona`: a farm of none of his zones (replacements happen): `baja`.
  if not v.in_my_regions then
    perform public.om_raise_alert('fuera_de_su_zona', 'baja', v.id, v.id, v.project_id, v.technician_id, v.opened_at, '{}'::jsonb);
  end if;

  -- The opening's own clock: what the phone said against the corrected time.
  v_skew := coalesce(abs(extract(epoch from v.client_opened_at - v.opened_at)) / 60, 0);

  if v.closed_at is null then
    select * into v_clock from public.om_clock_rule(v_skew, 0, false);
    perform public.om_raise_alert('reloj_corrido', v_clock.severity, v.id, v.id, v.project_id, v.technician_id, v.opened_at,
      jsonb_build_object('reason', v_clock.reason, 'skewMinutes', round(v_skew)));
    perform public.om_raise_alert('fuera_de_horario',
      public.om_hours_severity(public.om_at_night(v.opened_at), 0, public.om_outside_workday(v.opened_at, v.opened_at), null, false),
      v.id, v.id, v.project_id, v.technician_id, v.opened_at,
      jsonb_build_object('nightMinutes', 0, 'openedAtNight', public.om_at_night(v.opened_at), 'urgentMotive', null,
                         'inferredEnd', false, 'endUnproven', false, 'boundNightMinutes', 0));
    return;
  end if;

  -- Complete. Closed by him: published AND his closing reading in (it is taken as he taps CERRAR and may resolve
  -- after the close and the publish went out; it may be the `en_granja` that proves presence). Closed by the server
  -- (his next visit, or the sweep): the robot knows nothing of what is still on the phone, so only the time decides.
  -- Either way, OM_PLACE_SETTLE_HOURS (26) after the closing reached the server, whatever was on the phone had a day.
  v_settled := (v.reason = 'tecnico' and v.published
                and exists (select 1 from public.om_visit_fixes x where x.visit_id = v.id and x.kind = 'cierre'))
               or v.closing_received_at <= v_now - interval '26 hours';

  -- The readings, counted. Usable: `ok`, not mocked, and a place the phone could judge.
  select
    count(*)::integer as total,
    count(*) filter (where f.usable)::integer as usable,
    count(*) filter (where f.usable and f.place = 'en_granja')::integer as on_farm,
    count(*) filter (where f.usable and f.place = 'en_granja' and f.kind = 'cierre')::integer as closed_on_farm,
    count(*) filter (where f.usable and f.place = 'fuera')::integer as away,
    count(*) filter (where f.usable and f.place = 'fuera' and f.kind = 'durante')::integer as away_during,
    coalesce(extract(epoch from max(f.captured_at) filter (where f.usable and f.place = 'fuera')
                              - min(f.captured_at) filter (where f.usable and f.place = 'fuera')) / 60, 0) as away_span,
    coalesce(jsonb_agg(distinct f.kind) filter (where f.usable and f.place = 'fuera'), '[]'::jsonb) as away_kinds,
    count(*) filter (where f.usable and f.place = 'cerca')::integer as near,
    count(*) filter (where f.usable and f.place = 'otra_granja')::integer as other,
    count(*) filter (where f.usable and f.place = 'otra_granja' and f.other_group is not null
                     and f.other_group <> v.site_group)::integer as other_elsewhere,
    count(*) filter (where f.usable and f.place = 'otra_granja' and f.other_group = v.site_group)::integer as other_same_terrain,
    count(*) filter (where f.usable and f.place = 'otra_granja' and f.other_group is null)::integer as other_unknown,
    count(*) filter (where f.status = 'sin_permiso')::integer as no_permission,
    count(*) filter (where f.status = 'gps_apagado')::integer as gps_off,
    count(*) filter (where f.status = 'sin_lectura')::integer as no_reading,
    count(*) filter (where f.status = 'ok' and f.place = 'sin_ubicacion')::integer as imprecise,
    count(*) filter (where f.mocked is true)::integer as mocked,
    count(*) filter (where f.place = 'granja_sin_punto')::integer as without_point,
    count(*) filter (where f.auto_time is false)::integer as manual,
    coalesce(max(abs(extract(epoch from f.client_captured_at - f.captured_at))) / 60, 0) as skew,
    max(f.captured_at) as last_captured
  into r
  from (
    select x.kind, x.status, x.place, x.mocked, x.auto_time, x.captured_at, x.client_captured_at,
      x.status = 'ok' and x.mocked is not true and x.place in ('en_granja', 'cerca', 'otra_granja', 'fuera') as usable,
      o.site_group as other_group
    from public.om_visit_fixes x
    left join public.projects o on o.id = x.other_project_id
    where x.visit_id = v.id
  ) f;

  -- Presence proven (OyM 1): one usable `en_granja`. A mocked one is not usable, so never presence.
  v_presence := r.on_farm > 0;

  -- The point the phone judged by, and what is known of it.
  select * into v_point from public.om_point_at(v.project_id, v.opened_at);
  v_has_point_now := exists (select 1 from public.om_point_at(v.project_id, 'infinity'::timestamptz));
  select count(*) filter (where h.radius_differs), count(*) filter (where h.claimed_no_point)
    into v_radius_hints, v_claimed_no_point
  from public.om_fix_hints(v.id) h;
  if v.active then
    -- Flag a doubtful point first, so that this very visit is capped by it.
    perform public.om_check_doubtful_point(v.project_id, v.id);
  end if;
  if v_point.subject_id is not null then
    -- Confirmed: a usable `en_granja` of any visit to the farm while this point was in force (Solarverso's: in
    -- the OM_POINT_CONFIRM_DAYS, 180, before the visit or since).
    v_confirmed := exists (
      select 1 from public.om_visits xv join public.om_visit_fixes x on x.visit_id = xv.id
      where xv.project_id = v.project_id
        and x.status = 'ok' and x.mocked is not true and x.place = 'en_granja'
        and x.captured_at >= coalesce(v_point.set_at, v.opened_at - interval '180 days')
        and x.captured_at < coalesce(v_point.until, 'infinity'::timestamptz));
    -- In doubt: flagged and open, or corrected since the visit (the old one was probably wrong).
    v_doubtful := v_point.until is not null or public.om_doubtful_point_open(v_point.subject_id);
  end if;

  -- ─── Place (complete, active farm) ───
  if v_settled and v.active then
    if not v_presence then
      perform public.om_raise_alert('fuera_de_la_granja',
        public.om_place_severity(r.away, r.away_span, r.away_during, r.near, r.other, v_confirmed, v_doubtful),
        v.id, v.id, v.project_id, v.technician_id, v.opened_at,
        jsonb_build_object('away', r.away, 'near', r.near, 'otherFarm', r.other, 'kinds', r.away_kinds,
          'pointMayBeWrong', v_doubtful, 'pointUnconfirmed', not v_confirmed,
          'staleCatalog', v_radius_hints + v_claimed_no_point > 0));

      select o.code into v_other_code
      from public.om_visit_fixes x join public.projects o on o.id = x.other_project_id
      where x.visit_id = v.id and x.status = 'ok' and x.mocked is not true and x.place = 'otra_granja'
      order by (o.site_group = v.site_group), x.captured_at, x.id
      limit 1;
      perform public.om_raise_alert('en_otra_granja',
        public.om_other_farm_severity(r.other_elsewhere, r.other_same_terrain, r.other_unknown),
        v.id, v.id, v.project_id, v.technician_id, v.opened_at,
        jsonb_build_object('otherFarmCode', v_other_code, 'otherFarm', r.other,
          'sameTerrain', r.other_elsewhere = 0 and r.other_same_terrain > 0));

      -- `sin_ubicacion`: the farm had a point AT THE TIME of the visit (one set later is no reason to ask), and not
      -- one usable reading. At most `media`. A visit whose every reading truly said «the farm has no point» is
      -- `granja_sin_punto` instead.
      if r.usable = 0 and v_point.subject_id is not null
         and not (r.total > 0 and r.without_point = r.total and v_claimed_no_point = 0) then
        perform public.om_raise_alert('sin_ubicacion', 'media', v.id, v.id, v.project_id, v.technician_id, v.opened_at,
          jsonb_build_object('noPermission', r.no_permission, 'gpsOff', r.gps_off, 'noReading', r.no_reading,
            'imprecise', r.imprecise, 'mocked', r.mocked, 'farmWithoutPoint', v_claimed_no_point));
      end if;
    end if;

    -- `granja_sin_punto`: every reading said the farm has no point, and it has none: about the farm, nobody else.
    if r.total > 0 and r.without_point = r.total and not v_has_point_now then
      perform public.om_raise_alert('granja_sin_punto', 'baja', v.project_id, v.id, v.project_id, null, v.opened_at,
        jsonb_build_object('readings', r.total));
    end if;
  end if;

  -- ─── The phone (complete; any farm) ───
  if v_settled then
    perform public.om_raise_alert('ubicacion_simulada', public.om_mocked_severity(r.mocked),
      v.id, v.id, v.project_id, v.technician_id, v.opened_at, jsonb_build_object('count', r.mocked));
  end if;

  -- `reloj_corrido`, all of it: the opening, the closing and every reading; a jump between two readings of the
  -- same boot (phone time against the time since boot); a clock set by hand.
  v_skew := greatest(v_skew, r.skew, coalesce(abs(extract(epoch from v.client_closed_at - v.closed_at)) / 60, 0));
  select coalesce(max(abs(extract(epoch from (j.phone - j.prev_phone)) - (j.elapsed - j.prev_elapsed) / 1000.0)) / 60, 0)
    into v_jump
  from (
    select coalesce(x.client_captured_at, x.captured_at) as phone, x.elapsed_ms as elapsed,
      lag(coalesce(x.client_captured_at, x.captured_at)) over w as prev_phone,
      lag(x.elapsed_ms) over w as prev_elapsed
    from public.om_visit_fixes x
    where x.visit_id = v.id and x.boot_count is not null and x.elapsed_ms is not null
    window w as (partition by x.boot_count order by x.elapsed_ms, x.id)
  ) j
  where j.prev_elapsed is not null;
  select * into v_clock from public.om_clock_rule(v_skew, v_jump, r.manual > 0);
  perform public.om_raise_alert('reloj_corrido', v_clock.severity, v.id, v.id, v.project_id, v.technician_id, v.opened_at,
    jsonb_build_object('reason', v_clock.reason,
      'skewMinutes', round(case when v_clock.reason = 'salto' then v_jump else v_skew end)));

  -- ─── The report ───
  v_has_report := exists (select 1 from public.om_visit_media m where m.visit_id = v.id)
    or exists (select 1 from public.om_visit_texts t where t.visit_id = v.id and t.body <> '');

  -- `fuera_de_horario`. The end is the closing when he closed it. Otherwise that time is only an upper bound and
  -- the end is his LAST READING (never later than the bound): a text or a voice note can be made anywhere, later,
  -- so they never extend a visit. Night minutes up to an end not proven on the farm (inferred, or a closing whose
  -- own reading was not a usable `en_granja`: he closed it at home) are at most `media`; what the bound would give
  -- goes in the detail (`boundNightMinutes`), never in the severity.
  if v.reason = 'tecnico' then
    v_end := v.closed_at;
    v_end_unproven := r.closed_on_farm = 0;
  else
    v_end := least(v.closed_at, greatest(v.opened_at, coalesce(r.last_captured, v.opened_at)));
    v_end_unproven := true;
  end if;
  v_night := public.om_night_minutes(v.opened_at, v_end);
  -- Whether the report gives an urgent motive: what the last review that did not fail says (literals:
  -- `VisitMotive.EMERGENCY`, `VisitMotive.CORRECTIVE`: a corrective call-out at night is work too); with no such
  -- review, unknown if there is a report to read, and no if there is none.
  select coalesce((rv.extraction -> 'motivo' ->> 'tipo') in ('emergencia', 'correctivo'), false), true into v_excused, v_reviewed
  from public.om_visit_reviews rv
  where rv.visit_id = v.id and not rv.failed
  order by rv.created_at desc, rv.id desc
  limit 1;
  if v_reviewed is null then
    v_excused := case when v_has_report then null else false end;
  end if;
  perform public.om_raise_alert('fuera_de_horario',
    public.om_hours_severity(public.om_at_night(v.opened_at), v_night, public.om_outside_workday(v.opened_at, v_end),
                             v_excused, v_end_unproven),
    v.id, v.id, v.project_id, v.technician_id, v.opened_at,
    jsonb_build_object('nightMinutes', v_night, 'openedAtNight', public.om_at_night(v.opened_at), 'urgentMotive', v_excused,
      'inferredEnd', v.reason <> 'tecnico', 'endUnproven', v_end_unproven,
      'boundNightMinutes', public.om_night_minutes(v.opened_at, v.closed_at)));

  -- `enviada_tarde`: reached the server OM_LATE_ALERT_HOURS (24) after it was opened (no signal): `baja`.
  if v.received_at - v.opened_at > interval '24 hours' then
    perform public.om_raise_alert('enviada_tarde', 'baja', v.id, v.id, v.project_id, v.technician_id, v.opened_at,
      jsonb_build_object('hours', floor(extract(epoch from v.received_at - v.opened_at) / 3600)));
  end if;

  -- `visita_larga`: over OM_LONG_VISIT_HOURS (8), closed by the technician only (the other closings are bounds).
  if v.reason = 'tecnico' and v.closed_at - v.opened_at > interval '8 hours' then
    perform public.om_raise_alert('visita_larga', 'baja', v.id, v.id, v.project_id, v.technician_id, v.opened_at,
      jsonb_build_object('hours', floor(extract(epoch from v.closed_at - v.opened_at) / 3600)));
  end if;

  -- Theft and material read ANY review that did not fail, never only the last: a later voice note can retract
  -- what an earlier one said, and a retraction is not a reason to stop looking.
  select max(rv.removed_items) into v_removed from public.om_visit_reviews rv where rv.visit_id = v.id and not rv.failed;
  if coalesce(v_removed, 0) > 0 then
    perform public.om_raise_alert('material_retirado', 'media', v.id, v.id, v.project_id, v.technician_id, v.opened_at,
      jsonb_build_object('count', v_removed));
  end if;
  -- `robo_reportado` is a fact of the farm: it names nobody, least of all who reported it.
  if exists (select 1 from public.om_visit_reviews rv where rv.visit_id = v.id and not rv.failed and rv.reported_theft) then
    perform public.om_raise_alert('robo_reportado', 'alta', v.id, v.id, v.project_id, null, v.opened_at, '{}'::jsonb);
  end if;

  -- `sin_reporte`: closed by him or by his next visit, OM_REPORT_GRACE_HOURS (2) after the closing REACHED THE
  -- SERVER (the closing leaves the phone after its files), with no file and no text. An automatic closing is
  -- never this (the phone may still hold audio): that is `sin_cerrar`.
  if v.reason in ('tecnico', 'siguiente_visita') and v.closing_received_at + interval '2 hours' < v_now
     and not v_has_report then
    select count(distinct a.subject_id) into v_others
    from public.om_alerts a join public.om_visits ov on ov.id = a.visit_id
    where a.rule = 'sin_reporte' and a.person_id = v.technician_id
      and ov.opened_at >= v.opened_at - interval '14 days' and (ov.opened_at, ov.id) < (v.opened_at, v.id);
    perform public.om_raise_alert('sin_reporte', public.om_repeat_severity('media', v_others),
      v.id, v.id, v.project_id, v.technician_id, v.opened_at, jsonb_build_object('count', v_others));
  end if;

  -- `sin_cerrar`: it closed by itself. Forgetting is common: `baja`, and only the pattern raises it, once per
  -- OM_REPEAT_DAYS (14): a habitual forgetter is told to the channel once in the window, not at every visit.
  if v.reason = 'automatico' then
    select count(distinct a.subject_id) into v_others
    from public.om_alerts a join public.om_visits ov on ov.id = a.visit_id
    where a.rule = 'sin_cerrar' and a.person_id = v.technician_id
      and ov.opened_at >= v.opened_at - interval '14 days' and (ov.opened_at, ov.id) < (v.opened_at, v.id);
    v_severity := public.om_repeat_severity('baja', v_others);
    if v_severity = 'media' and exists (
      select 1 from public.om_alerts a join public.om_visits ov on ov.id = a.visit_id
      where a.rule = 'sin_cerrar' and a.severity = 'media' and a.person_id = v.technician_id and a.visit_id <> v.id
        and ov.opened_at >= v.opened_at - interval '14 days' and (ov.opened_at, ov.id) < (v.opened_at, v.id)) then
      v_severity := 'baja';
    end if;
    perform public.om_raise_alert('sin_cerrar', v_severity,
      v.id, v.id, v.project_id, v.technician_id, v.opened_at, jsonb_build_object('count', v_others));
  end if;
end;
$$;

-- The `alta` and `media` alerts not posted yet, for the private channel: the highest of each rule and subject,
-- of the last OM_ALERT_POST_DAYS (7), never of a test farm (an alert of no farm is posted too); those of one visit,
-- or all. `person_name` is whom it looks at; `reporter_name` only for a theft reported (who told of it, never its
-- subject): a doubtful point or any other fact of a farm names nobody. Internal.
create function public.om_unposted_alerts(p_visit_id uuid, p_limit integer)
returns table (
  alert_id uuid, rule public.om_alert_rule, severity public.om_alert_severity, person_name text,
  reporter_name text, project_code text, project_name text, opened_at timestamptz, detail jsonb
)
language sql stable
security definer
set search_path = ''
as $$
  select a.id, a.rule, a.severity,
    case
      when a.person_id is null then null
      when a.person_id = vi.technician_id then vi.technician_name
      else coalesce(nullif(u.raw_app_meta_data ->> 'name', ''), 'Persona')
    end,
    case when a.rule = 'robo_reportado' then vi.technician_name end,
    p.code, p.name, vi.opened_at, a.detail
  from public.om_alerts a
  left join public.projects p on p.id = a.project_id
  left join public.om_visits vi on vi.id = a.visit_id
  left join auth.users u on u.id = a.person_id
  where a.severity in ('alta', 'media')
    and not coalesce(p.is_test, false)
    and a.raised_at >= public.report_clock() - interval '7 days'
    and (p_visit_id is null or a.visit_id = p_visit_id)
    and not exists (select 1 from public.om_alert_posts o where o.alert_id = a.id)
    and not exists (select 1 from public.om_alerts h
                    where h.rule = a.rule and h.subject_id = a.subject_id and h.severity > a.severity)
  order by a.severity desc, a.raised_at, a.id
  limit p_limit
$$;

revoke execute on function public.om_point_at(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.om_fix_hints(uuid) from public, anon, authenticated;
revoke execute on function public.om_raise_alert(public.om_alert_rule, public.om_alert_severity, uuid, uuid, uuid, uuid, timestamptz, jsonb)
  from public, anon, authenticated;
revoke execute on function public.om_doubtful_point_open(uuid) from public, anon, authenticated;
revoke execute on function public.om_check_doubtful_point(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.om_evaluate_visit(uuid) from public, anon, authenticated;
revoke execute on function public.om_unposted_alerts(uuid, integer) from public, anon, authenticated;

-- ─── The robot ───────────────────────────────────────────────────────────────

-- Evaluates one visit (when it opens, when it is published, and in the sweep) and returns its `alta` and
-- `media` alerts not posted yet. A visit that does not exist returns nothing.
create function public.evaluate_visit_alerts(p_visit_id uuid)
returns table (
  alert_id uuid, rule public.om_alert_rule, severity public.om_alert_severity, person_name text,
  reporter_name text, project_code text, project_name text, opened_at timestamptz, detail jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot evalúa las alertas.' using errcode = '42501';
  end if;
  if p_visit_id is null then
    return;
  end if;
  -- One evaluation at a time, before any read or insert (see LOCK ORDER in the header).
  perform pg_advisory_xact_lock(hashtextextended('om_alerts', 0));
  perform public.om_evaluate_visit(p_visit_id);
  return query select * from public.om_unposted_alerts(p_visit_id, 100);
end;
$$;

-- Closes, `automatico`, every visit open OM_AUTO_CLOSE_HOURS (12) after its opening AND after it reached the
-- server (a visit that arrived late gets the time its phone needs to send its own close), at
-- least(opened_at + 12 h, the opening of its successor: the technician's next visit by (opened_at, id)).
-- LOCK ORDER: every per-technician lock first, in one order; then the read, under them; then one insert (which
-- takes the ledger's lock). At most OM_SWEEP_MAX_TECHNICIANS (200) technicians per run (`capped` says the rest
-- wait for the next one). The server's clock decides, never the caller's.
create function public.sweep_om_visits()
returns table (visit_id uuid, closed_at timestamptz, capped boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := public.report_clock();
  v_technicians uuid[];
  v_technician uuid;
  v_capped boolean;
  c_max_technicians constant integer := 200; -- OM_SWEEP_MAX_TECHNICIANS
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot cierra las visitas que quedaron abiertas.' using errcode = '42501';
  end if;

  select array_agg(t.technician_id order by t.technician_id) into v_technicians
  from (
    select distinct sv.technician_id
    from public.om_visits sv
    where sv.opened_at <= v_now - interval '12 hours' and sv.received_at <= v_now - interval '12 hours'
      and not exists (select 1 from public.om_visit_closings sc where sc.visit_id = sv.id)
    order by sv.technician_id
    limit c_max_technicians + 1
  ) t;
  if v_technicians is null then
    return;
  end if;
  v_capped := cardinality(v_technicians) > c_max_technicians;
  v_technicians := v_technicians[1:c_max_technicians];

  foreach v_technician in array v_technicians loop
    perform pg_advisory_xact_lock(hashtextextended('om_visits:' || v_technician::text, 0));
  end loop;

  return query
  with closed as (
    insert into public.om_visit_closings (visit_id, closed_at, reason, closed_by, received_at)
    select sv.id,
      least(sv.opened_at + interval '12 hours',
            coalesce((select min(n.opened_at) from public.om_visits n
                      where n.technician_id = sv.technician_id and (n.opened_at, n.id) > (sv.opened_at, sv.id)),
                     'infinity'::timestamptz)),
      'automatico', null, clock_timestamp()
    from public.om_visits sv
    where sv.technician_id = any (v_technicians)
      and sv.opened_at <= v_now - interval '12 hours' and sv.received_at <= v_now - interval '12 hours'
      and not exists (select 1 from public.om_visit_closings sc where sc.visit_id = sv.id)
    order by sv.opened_at, sv.id
    on conflict (visit_id) do nothing
    returning om_visit_closings.visit_id as closed_visit, om_visit_closings.closed_at as closed_time
  )
  select cl.closed_visit, cl.closed_time, v_capped from closed cl;
end;
$$;

-- The visits the sweep evaluates again: those whose closing reached the server in the last
-- OM_SWEEP_LOOKBACK_DAYS (7: a missed run, or two, loses nothing), oldest first (the ones closest to leaving the
-- window), at most p_limit.
create function public.om_visits_to_evaluate(p_limit integer)
returns table (visit_id uuid)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot evalúa las alertas.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;

  return query
  select c.visit_id from public.om_visit_closings c
  where c.received_at > public.report_clock() - interval '7 days'
  order by c.received_at, c.visit_id
  limit p_limit;
end;
$$;

-- The rules of a farm, for the sweep: `punto_cambiado` for every correction of a point in the last
-- OM_POINT_CHANGE_DAYS (15) (it looks at the admin who made it, through the point: subject; it happened when the
-- point was set), and `punto_dudoso` for every active farm visited in the last 30 days. Each point and each farm on
-- its own: one that fails is a warning and is counted in `skipped` (the sweep logs it), and the rest are still raised.
-- The reason goes trimmed and cut to 300 characters, whatever an older row holds. How many alerts were added.
create function public.evaluate_farm_alerts() returns table (raised integer, skipped integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_point record;
  v_farm uuid;
  v_raised integer := 0;
  v_skipped integer := 0;
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot evalúa las alertas.' using errcode = '42501';
  end if;
  -- One evaluation at a time, before any read or insert (see LOCK ORDER in the header).
  perform pg_advisory_xact_lock(hashtextextended('om_alerts', 0));

  for v_point in
    select f.id, f.project_id, f.radius_m, f.set_by_name, f.reason, f.set_at
    from public.om_farm_points f
    where f.set_at >= v_now - interval '15 days'
    order by f.set_at, f.id
  loop
    begin
      if public.om_raise_alert('punto_cambiado', 'media', v_point.id, null, v_point.project_id, null, v_point.set_at,
           jsonb_build_object('setByName', v_point.set_by_name, 'radiusM', v_point.radius_m,
                              'reason', left(btrim(v_point.reason, E' \t\n\r'), 300)))
         is not null then
        v_raised := v_raised + 1;
      end if;
    exception when others then
      raise warning 'punto_cambiado of point % left out: %', v_point.id, sqlerrm;
      v_skipped := v_skipped + 1;
    end;
  end loop;

  for v_farm in
    select distinct q.project_id
    from public.om_visits q join public.projects p on p.id = q.project_id
    where p.active and q.opened_at >= v_now - interval '30 days'
    order by q.project_id
  loop
    begin
      if public.om_check_doubtful_point(v_farm, null) is not null then
        v_raised := v_raised + 1;
      end if;
    exception when others then
      raise warning 'punto_dudoso of farm % left out: %', v_farm, sqlerrm;
      v_skipped := v_skipped + 1;
    end;
  end loop;

  return query select v_raised, v_skipped;
end;
$$;

-- The `alta` and `media` alerts not posted yet, all of them (see `om_unposted_alerts`), at most p_limit.
create function public.unposted_om_alerts(p_limit integer)
returns table (
  alert_id uuid, rule public.om_alert_rule, severity public.om_alert_severity, person_name text,
  reporter_name text, project_code text, project_name text, opened_at timestamptz, detail jsonb
)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot publica las alertas.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;
  return query select * from public.om_unposted_alerts(null, p_limit);
end;
$$;

-- Claims these posts before they are made, for the private channel `p_channel`, and returns the ones it claimed:
-- one not recorded yet whose claim is free or older than OM_CLAIM_MINUTES (15). `message_id` comes back when a
-- run already posted it and died before recording it: record that one, never post it again. One statement: two
-- runs at once never claim the same key. A key of another shape is ignored. The private channel must never be a
-- farm's thread (a mis-pasted id would tell the technicians): 22023, and nothing is claimed.
create function public.claim_om_posts(p_keys text[], p_channel text)
returns table (key text, message_id text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot publica en el canal privado.' using errcode = '42501';
  end if;
  if p_channel is null or exists (select 1 from public.projects p where p.discord_thread_id = p_channel) then
    raise exception 'El canal privado no puede ser el hilo de una granja.' using errcode = '22023';
  end if;

  return query
  insert into public.om_post_claims as c (key, claimed_at)
  select k.key, clock_timestamp()
  from (select distinct unnest(coalesce(p_keys, '{}')) as key) k
  where k.key ~ '^om-(alert:[0-9a-f-]{36}|resumen:[0-9]{4}-[0-9]{2}-[0-9]{2}|registro:[0-9]{4}-[0-9]{2}-[0-9]{2})$'
    and not exists (select 1 from public.om_alert_posts o where 'om-alert:' || o.alert_id::text = k.key)
    and not exists (select 1 from public.om_daily_posts d where 'om-' || d.kind::text || ':' || d.day::text = k.key)
  on conflict on constraint om_post_claims_pkey do update set claimed_at = excluded.claimed_at
    where c.claimed_at < clock_timestamp() - interval '15 minutes'
  returning c.key, c.message_id;
end;
$$;

-- The message a claimed post went out as, kept on its claim until it is recorded (the first one noted stays).
create function public.note_om_post(p_key text, p_message_id text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot publica en el canal privado.' using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'El identificador del mensaje no es válido.' using errcode = '22023';
  end if;
  update public.om_post_claims c set message_id = p_message_id where c.key = p_key and c.message_id is null;
end;
$$;

-- Gives back claims whose post failed, so that a later run tries them again.
create function public.release_om_posts(p_keys text[]) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot publica en el canal privado.' using errcode = '42501';
  end if;
  delete from public.om_post_claims c where c.key = any (coalesce(p_keys, '{}'));
end;
$$;

-- The alert's message in the private channel: once, the first stays, and the stored id is returned (a run that
-- posted twice learns which message is the alert's). The alert must exist.
create function public.record_om_alert_post(p_alert_id uuid, p_message_id text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stored text;
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot registra lo que publica.' using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'El identificador del mensaje no es válido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.om_alerts a where a.id = p_alert_id) then
    raise exception 'Esa alerta no existe.' using errcode = '22023';
  end if;

  insert into public.om_alert_posts (alert_id, discord_message_id, posted_at)
  values (p_alert_id, p_message_id, clock_timestamp())
  on conflict (alert_id) do nothing;

  select o.discord_message_id into v_stored from public.om_alert_posts o where o.alert_id = p_alert_id;
  return v_stored;
end;
$$;

-- The day's summary or head, once per day and kind; the stored id is returned. A head that was whole names its
-- link, which must be in the chain with that hash (22023 otherwise); one that was not names none.
create function public.record_om_daily_post(
  p_day date, p_kind public.om_daily_post_kind, p_message_id text,
  p_ledger_seq bigint, p_ledger_hash text, p_ledger_ok boolean
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stored text;
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot registra lo que publica.' using errcode = '42501';
  end if;
  if p_day is null or p_kind is null or p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'Los datos de la publicación no son válidos.' using errcode = '22023';
  end if;
  if p_kind = 'resumen' and (p_ledger_seq is not null or p_ledger_hash is not null or p_ledger_ok is not null) then
    raise exception 'Los datos de la publicación no son válidos.' using errcode = '22023';
  end if;
  if p_kind = 'registro' and (p_ledger_ok is null
       or (p_ledger_ok and not exists (select 1 from public.om_ledger l where l.seq = p_ledger_seq and l.hash = p_ledger_hash))
       or (not p_ledger_ok and (p_ledger_seq is not null or p_ledger_hash is not null))) then
    raise exception 'Ese eslabón no está en el registro.' using errcode = '22023';
  end if;

  insert into public.om_daily_posts (day, kind, discord_message_id, ledger_seq, ledger_hash, ledger_ok, posted_at)
  values (p_day, p_kind, p_message_id, p_ledger_seq, p_ledger_hash, p_ledger_ok, clock_timestamp())
  on conflict (day, kind) do nothing;

  select d.discord_message_id into v_stored from public.om_daily_posts d where d.day = p_day and d.kind = p_kind;
  return v_stored;
end;
$$;

-- The last head published whole: where the next check of the record starts. Robot or auditors.
create function public.om_last_published_head() returns table (seq bigint, hash text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (public.is_reminder_bot() or public.is_auditor()) then
    raise exception 'Solo auditoría lee el registro.' using errcode = '42501';
  end if;
  return query
  select d.ledger_seq, d.ledger_hash from public.om_daily_posts d
  where d.kind = 'registro' and d.ledger_ok and d.ledger_seq is not null
  order by d.ledger_seq desc, d.day desc
  limit 1;
end;
$$;

-- Checks the record from a head published before (`p_seq`, `p_hash`: the robot's own copy of what it posted):
-- first that the link at that seq still has that hash (a chain rewritten from there or before fails here);
-- then, link by link and at most p_limit of them, what `verify_om_ledger` checks; then that every chained table
-- holds exactly as many rows as the record has links for it (a row slipped in without a link, or one deleted,
-- shows as `unlinked` = 'table:rows/links'). Without a head it starts at the first link. `last_seq`/`last_hash`
-- are the last link found whole (what to publish), `complete` whether it reached the head. HONEST LIMIT: a row
-- changed behind the triggers BEFORE the head is found only by the full `verify_om_ledger()`. Robot or auditors.
create function public.verify_om_ledger_since(p_seq bigint, p_hash text, p_limit integer)
returns table (ok boolean, checked bigint, broken_at bigint, unlinked text, last_seq bigint, last_hash text, complete boolean)
language plpgsql stable
security definer
set search_path = ''
set timezone = 'UTC'
set extra_float_digits = '1'
as $$
#variable_conflict use_column
declare
  v_link record;
  v_table record;
  v_prev text := repeat('0', 64);
  v_prev_at timestamptz := '-infinity';
  v_prev_seq bigint := null;
  v_checked bigint := 0;
  v_rows bigint;
  v_links bigint;
  v_link_counts jsonb;
begin
  if not (public.is_auditor() or public.is_reminder_bot()) then
    raise exception 'Solo auditoría verifica el registro.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 50000 or (p_seq is null) <> (p_hash is null) then
    raise exception 'Los datos de la verificación no son válidos.' using errcode = '22023';
  end if;

  if p_seq is not null then
    select l.hash, l.at into v_prev, v_prev_at from public.om_ledger l where l.seq = p_seq;
    if v_prev is distinct from p_hash then
      return query select false, 0::bigint, p_seq, null::text, null::bigint, null::text, false;
      return;
    end if;
    v_prev_seq := p_seq;
  end if;

  for v_link in select l.seq, l.table_name, l.row_id, l.row_hash, l.prev_hash, l.hash, l.at
                from public.om_ledger l where l.seq > coalesce(p_seq, 0) order by l.seq limit p_limit
  loop
    v_checked := v_checked + 1;
    if v_link.prev_hash <> v_prev
       or v_link.at < v_prev_at
       or v_link.hash <> public.om_chain_hash(v_link.prev_hash, v_link.table_name, v_link.row_id, v_link.row_hash, v_link.at)
       or v_link.row_hash is distinct from public.om_row_hash(v_link.table_name, v_link.row_id) then
      return query select false, v_checked, v_link.seq, null::text, v_prev_seq, case when v_prev_seq is null then null else v_prev end, false;
      return;
    end if;
    v_prev := v_link.hash;
    v_prev_at := v_link.at;
    v_prev_seq := v_link.seq;
  end loop;

  -- The links of each table, counted in ONE pass over the record.
  select coalesce(jsonb_object_agg(k.table_name, k.links), '{}'::jsonb) into v_link_counts
  from (select l.table_name, count(*) as links from public.om_ledger l group by l.table_name) k;
  for v_table in
    select c.relname::text as name
    from pg_catalog.pg_trigger tg
    join pg_catalog.pg_class c on c.oid = tg.tgrelid
    where tg.tgfoid = 'public.om_ledger_append()'::regprocedure and c.relnamespace = 'public'::regnamespace
    order by c.relname
  loop
    execute format('select count(*) from public.%I', v_table.name) into v_rows;
    v_links := coalesce((v_link_counts ->> v_table.name)::bigint, 0);
    if v_rows <> v_links then
      return query select false, v_checked, null::bigint, v_table.name || ':' || v_rows || '/' || v_links,
        v_prev_seq, case when v_prev_seq is null then null else v_prev end, false;
      return;
    end if;
  end loop;

  return query select true, v_checked, null::bigint, null::text, v_prev_seq,
    case when v_prev_seq is null then null else v_prev end,
    not exists (select 1 from public.om_ledger l where l.seq > coalesce(v_prev_seq, 0));
end;
$$;

-- The day's numbers for the summary (a Bogotá day; never a test farm, and an alert of no farm counts): visits opened,
-- and alerts raised by severity, each rule and subject counted once at its highest; and the low ones by rule. Robot or
-- auditors.
create function public.om_day_summary(p_date date)
returns table (visits integer, alta integer, media integer, baja integer, low_rules jsonb)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if not (public.is_reminder_bot() or public.is_auditor()) then
    raise exception 'Solo auditoría lee las alertas.' using errcode = '42501';
  end if;
  if p_date is null then
    raise exception 'Falta el día.' using errcode = '22023';
  end if;
  v_from := p_date::timestamp at time zone 'America/Bogota';
  v_to := (p_date + 1)::timestamp at time zone 'America/Bogota';

  return query
  with effective as (
    select a.rule, max(a.severity) as top
    from public.om_alerts a left join public.projects p on p.id = a.project_id
    where not coalesce(p.is_test, false) and a.raised_at >= v_from and a.raised_at < v_to
    group by a.rule, a.subject_id
  )
  select
    (select count(*) from public.om_visits sv join public.projects p on p.id = sv.project_id
     where not p.is_test and sv.opened_at >= v_from and sv.opened_at < v_to)::integer,
    (select count(*) from effective e where e.top = 'alta')::integer,
    (select count(*) from effective e where e.top = 'media')::integer,
    (select count(*) from effective e where e.top = 'baja')::integer,
    coalesce((select jsonb_object_agg(x.rule, x.n)
              from (select e.rule::text as rule, count(*) as n from effective e where e.top = 'baja' group by e.rule) x),
             '{}'::jsonb);
end;
$$;

-- A farm's thread refused the bot (Discord said so, with its status and code): recorded, so that the sweep stops
-- offering that farm's unpublished visits for a backoff and auditors see which threads are unreachable.
create function public.record_om_thread_refusal(p_project_id uuid, p_thread_id text, p_status integer, p_code integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot registra lo que publica.' using errcode = '42501';
  end if;
  if p_thread_id is null or p_thread_id !~ '^[0-9]+$'
     or not exists (select 1 from public.projects p where p.id = p_project_id) then
    raise exception 'Los datos del hilo no son válidos.' using errcode = '22023';
  end if;
  insert into public.om_thread_refusals (project_id, thread_id, status, code, refused_at)
  values (p_project_id, p_thread_id, p_status, p_code, public.report_clock());
end;
$$;

-- What the sweep publishes in the farm's thread when nobody did: closed visits whose closing reached the server
-- more than OM_PUBLISH_GRACE_HOURS (1) ago and less than OM_OPEN_DAYS (15), with no post, on a farm with a
-- thread that is not waiting its backoff after refusing the bot (1, 2, 4, then every 8 days by its refusals since a post
-- last went out there; a new thread starts afresh); the shape of `visit_for_publish`, oldest first, at most p_limit (1–50). The robot never
-- reads the files themselves (the bucket is the author's and the office's): it posts the text only.
create function public.visits_to_publish(p_limit integer)
returns table (visit_id uuid, payload jsonb)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot publica lo que nadie publicó.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'Página fuera de rango.' using errcode = '22023';
  end if;

  return query
  select sv.id, jsonb_build_object(
    'visit', jsonb_build_object('id', sv.id, 'projectId', sv.project_id, 'openedAt', sv.opened_at,
      'technicianName', sv.technician_name, 'receivedAt', sv.received_at),
    'closing', jsonb_build_object('closedAt', c.closed_at, 'reason', c.reason),
    'farm', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'discordThreadId', p.discord_thread_id),
    'review', public.om_review_json(sv.id, false),
    'goodReview', public.om_review_json(sv.id, true),
    'text', public.om_text_json(sv.id),
    'textsReceivedAt', (select max(t.received_at) from public.om_visit_texts t where t.visit_id = sv.id),
    'media', public.om_media_json(sv.id),
    'postedMessageId', null)
  from public.om_visit_closings c
  join public.om_visits sv on sv.id = c.visit_id
  join public.projects p on p.id = sv.project_id
  where p.discord_thread_id is not null
    and c.received_at <= public.report_clock() - interval '1 hour'
    and c.received_at > public.report_clock() - interval '15 days'
    and not exists (select 1 from public.om_visit_posts o where o.visit_id = sv.id)
    and not exists (
      select 1 from (
        -- CONSECUTIVE refusals: those since a post last went out in that farm (a thread that works again starts afresh).
        select count(*) as refusals, max(t.refused_at) as last_refused
        from public.om_thread_refusals t
        where t.project_id = p.id and t.thread_id = p.discord_thread_id
          and t.refused_at > coalesce((select max(o.posted_at) from public.om_visit_posts o where o.project_id = p.id),
                                      '-infinity'::timestamptz)
      ) b
      where b.refusals > 0
        -- 1, 2, 4, then 8 days: a lookup capped by `least`, never a power that could overflow however many refusals.
        and b.last_refused > public.report_clock() - make_interval(days => (array[1, 2, 4, 8])[least(b.refusals, 4)::integer]))
  order by c.received_at, sv.id
  limit p_limit;
end;
$$;

-- ─── The auditors ────────────────────────────────────────────────────────────

-- The alerts raised in a span of Bogotá days, one row per rule and subject (its highest severity), with when the
-- fact happened and the last review of THAT row: a review of a lower level does not close an escalation;
-- `p_open_only`: the ones nobody reviewed. `alta` first, then the newest. A demo account sees the test farms' only,
-- anyone else never them; an alert of no farm is everyone's. Range up to 31 days; page 1–100.
create function public.om_alerts_between(p_from date, p_to date, p_open_only boolean, p_limit integer, p_offset integer)
returns table (
  id uuid, rule public.om_alert_rule, severity public.om_alert_severity, occurred_at timestamptz, raised_at timestamptz,
  visit_id uuid, project_code text, project_name text, person_name text, detail jsonb,
  verdict public.om_alert_verdict, reviewed_by_name text, reviewed_at timestamptz
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_auditor() then
    raise exception 'Esta vista es solo para auditoría.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30
     or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
    raise exception 'Elige un rango de hasta 31 días.' using errcode = '22023';
  end if;

  return query
  select a.id, a.rule, a.severity, a.occurred_at, a.raised_at, a.visit_id, p.code, p.name,
    case
      when a.person_id is null then null
      when a.person_id = vi.technician_id then vi.technician_name
      else coalesce(nullif(u.raw_app_meta_data ->> 'name', ''), 'Persona')
    end,
    a.detail, lr.verdict, lr.reviewed_by_name, lr.reviewed_at
  from public.om_alerts a
  left join public.projects p on p.id = a.project_id
  left join public.om_visits vi on vi.id = a.visit_id
  left join auth.users u on u.id = a.person_id
  left join lateral (
    select r.verdict, r.reviewed_by_name, r.reviewed_at
    from public.om_alert_reviews r
    where r.alert_id = a.id
    order by r.reviewed_at desc, r.id desc
    limit 1
  ) lr on true
  where coalesce(p.is_test, false) = public.is_demo_account()
    and a.raised_at >= (p_from::timestamp at time zone 'America/Bogota')
    and a.raised_at < ((p_to + 1)::timestamp at time zone 'America/Bogota')
    and not exists (select 1 from public.om_alerts h
                    where h.rule = a.rule and h.subject_id = a.subject_id and h.severity > a.severity)
    and (not coalesce(p_open_only, false) or lr.verdict is null)
  order by a.severity desc, a.raised_at desc, a.id
  limit p_limit offset p_offset;
end;
$$;

-- An auditor's conclusion on an alert, with a note of 3 to 1.000 characters: added, never replacing the earlier
-- ones. Who and her name come from the session; never about an alert whose subject she is.
create function public.review_om_alert(p_alert_id uuid, p_verdict public.om_alert_verdict, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_auditor() then
    raise exception 'Esta vista es solo para auditoría.' using errcode = '42501';
  end if;
  if p_verdict is null or p_note is null or char_length(btrim(p_note, E' \t\n\r')) not between 3 and 1000 then
    raise exception 'La revisión necesita una conclusión y una nota de 3 a 1.000 caracteres.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.om_alerts a where a.id = p_alert_id) then
    raise exception 'Esa alerta no existe.' using errcode = '22023';
  end if;
  -- Nobody judges an alert about herself: supervisors may be the subject of one too.
  if exists (select 1 from public.om_alerts a where a.id = p_alert_id and a.person_id = auth.uid()) then
    raise exception 'No puedes revisar una alerta sobre ti.' using errcode = '42501';
  end if;

  insert into public.om_alert_reviews (alert_id, verdict, note, reviewed_by, reviewed_by_name, reviewed_at)
  values (p_alert_id, p_verdict, btrim(p_note, E' \t\n\r'), auth.uid(), left(public.author_display_name(), 120),
          clock_timestamp());
end;
$$;

-- Everything an auditor reads of one visit (A.4): the visit with what its phone claimed, the farm, the closing
-- (an inferred time says so), each reading's fact (the other farm's code, the radius it judged with, the hints
-- of an old catalog), the point it was judged against (never its coordinates) and when a visit last confirmed
-- it, the visit's alerts with their reviews, every review of Claude, and whether the phone is new for him or
-- was used by another technician.
create function public.visit_audit(p_visit_id uuid) returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.is_auditor() then
    raise exception 'Esta vista es solo para auditoría.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'visit', jsonb_build_object('id', v.id, 'technicianId', v.technician_id, 'technicianName', v.technician_name,
      'openedAt', v.opened_at, 'clientOpenedAt', v.client_opened_at, 'receivedAt', v.received_at,
      'inMyRegions', v.in_my_regions, 'platform', v.platform, 'appVersion', v.app_version, 'deviceId', v.device_id),
    'farm', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'active', p.active,
      'inOperation', p.in_operation, 'isTest', p.is_test),
    'closing', (select jsonb_build_object('closedAt', c.closed_at, 'clientClosedAt', c.client_closed_at,
                  'reason', c.reason, 'receivedAt', c.received_at, 'inferred', c.reason <> 'tecnico')
                from public.om_visit_closings c where c.visit_id = v.id),
    'readings', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'status', f.status, 'capturedAt', f.captured_at,
          'clientCapturedAt', f.client_captured_at, 'receivedAt', f.received_at, 'place', f.place,
          'otherFarmCode', o.code, 'radiusM', f.radius_m, 'mocked', f.mocked, 'elapsedMs', f.elapsed_ms,
          'bootCount', f.boot_count, 'autoTime', f.auto_time, 'radiusDiffers', coalesce(h.radius_differs, false),
          'claimedNoPoint', coalesce(h.claimed_no_point, false)) order by f.captured_at, f.id)
      from public.om_visit_fixes f
      left join public.projects o on o.id = f.other_project_id
      left join public.om_fix_hints(v.id) h on h.fix_id = f.id
      where f.visit_id = v.id), '[]'::jsonb),
    'point', (
      select jsonb_build_object('source', case when e.point_id is null then 'solarverso' else 'corregido' end,
        'setAt', e.set_at, 'setByName', e.set_by_name, 'radiusM', e.radius_m, 'correctedSince', e.until is not null,
        'confirmedAt', (
          select max(x.captured_at) from public.om_visits xv join public.om_visit_fixes x on x.visit_id = xv.id
          where xv.project_id = v.project_id and x.status = 'ok' and x.mocked is not true and x.place = 'en_granja'
            and x.captured_at >= coalesce(e.set_at, v.opened_at - interval '180 days')
            and x.captured_at < coalesce(e.until, 'infinity'::timestamptz)))
      from public.om_point_at(v.project_id, v.opened_at) e),
    'alerts', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'rule', a.rule, 'severity', a.severity, 'occurredAt', a.occurred_at,
          'raisedAt', a.raised_at,
          'detail', a.detail, 'reviews', coalesce((
            select jsonb_agg(jsonb_build_object('verdict', r.verdict, 'note', r.note, 'reviewedByName', r.reviewed_by_name,
                'reviewedAt', r.reviewed_at) order by r.reviewed_at, r.id)
            from public.om_alert_reviews r where r.alert_id = a.id), '[]'::jsonb)) order by a.raised_at, a.id)
      from public.om_alerts a where a.visit_id = v.id), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'failed', r.failed,
          'covered', to_jsonb(r.covered), 'removedItems', r.removed_items, 'reportedTheft', r.reported_theft,
          'extraction', r.extraction) order by r.created_at, r.id)
      from public.om_visit_reviews r where r.visit_id = v.id), '[]'::jsonb),
    'device', jsonb_build_object(
      'firstVisitFromDevice', v.device_id is not null and not exists (
        select 1 from public.om_visits d
        where d.device_id = v.device_id and d.technician_id = v.technician_id and (d.opened_at, d.id) < (v.opened_at, v.id)),
      'otherTechnicians', coalesce((
        select jsonb_agg(distinct d.technician_name) from public.om_visits d
        where v.device_id is not null and d.device_id = v.device_id and d.technician_id <> v.technician_id), '[]'::jsonb))
  ) into v_result
  from public.om_visits v
  join public.projects p on p.id = v.project_id
  where v.id = p_visit_id
    -- A test farm's visit is a demo account's only, the way its alerts are.
    and p.is_test = public.is_demo_account();

  if v_result is null then
    raise exception 'Esa visita no existe.' using errcode = '22023';
  end if;
  return v_result;
end;
$$;

-- ─── Privileges of the API's functions ───────────────────────────────────────

revoke execute on function public.evaluate_visit_alerts(uuid) from public, anon;
grant execute on function public.evaluate_visit_alerts(uuid) to authenticated;
revoke execute on function public.sweep_om_visits() from public, anon;
grant execute on function public.sweep_om_visits() to authenticated;
revoke execute on function public.om_visits_to_evaluate(integer) from public, anon;
grant execute on function public.om_visits_to_evaluate(integer) to authenticated;
revoke execute on function public.evaluate_farm_alerts() from public, anon;
grant execute on function public.evaluate_farm_alerts() to authenticated;
revoke execute on function public.unposted_om_alerts(integer) from public, anon;
grant execute on function public.unposted_om_alerts(integer) to authenticated;
revoke execute on function public.claim_om_posts(text[], text) from public, anon;
grant execute on function public.claim_om_posts(text[], text) to authenticated;
revoke execute on function public.note_om_post(text, text) from public, anon;
grant execute on function public.note_om_post(text, text) to authenticated;
revoke execute on function public.record_om_thread_refusal(uuid, text, integer, integer) from public, anon;
grant execute on function public.record_om_thread_refusal(uuid, text, integer, integer) to authenticated;
revoke execute on function public.release_om_posts(text[]) from public, anon;
grant execute on function public.release_om_posts(text[]) to authenticated;
revoke execute on function public.record_om_alert_post(uuid, text) from public, anon;
grant execute on function public.record_om_alert_post(uuid, text) to authenticated;
revoke execute on function public.record_om_daily_post(date, public.om_daily_post_kind, text, bigint, text, boolean) from public, anon;
grant execute on function public.record_om_daily_post(date, public.om_daily_post_kind, text, bigint, text, boolean) to authenticated;
revoke execute on function public.om_last_published_head() from public, anon;
grant execute on function public.om_last_published_head() to authenticated;
revoke execute on function public.verify_om_ledger_since(bigint, text, integer) from public, anon;
grant execute on function public.verify_om_ledger_since(bigint, text, integer) to authenticated;
revoke execute on function public.om_day_summary(date) from public, anon;
grant execute on function public.om_day_summary(date) to authenticated;
revoke execute on function public.visits_to_publish(integer) from public, anon;
grant execute on function public.visits_to_publish(integer) to authenticated;
revoke execute on function public.om_alerts_between(date, date, boolean, integer, integer) from public, anon;
grant execute on function public.om_alerts_between(date, date, boolean, integer, integer) to authenticated;
revoke execute on function public.review_om_alert(uuid, public.om_alert_verdict, text) from public, anon;
grant execute on function public.review_om_alert(uuid, public.om_alert_verdict, text) to authenticated;
revoke execute on function public.visit_audit(uuid) from public, anon;
grant execute on function public.visit_audit(uuid) to authenticated;

-- ─── The server's service key ────────────────────────────────────────────────

-- It writes nothing of the alerts and reads none, and runs none of the internals. (Where the role does not exist,
-- as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.om_alerts, public.om_alert_posts, public.om_alert_reviews,
      public.om_daily_posts, public.om_post_claims, public.om_thread_refusals from service_role;
    revoke select on public.om_alerts, public.om_alert_posts, public.om_alert_reviews, public.om_daily_posts,
      public.om_post_claims, public.om_thread_refusals from service_role;
    revoke execute on function public.om_point_at(uuid, timestamptz) from service_role;
    revoke execute on function public.om_fix_hints(uuid) from service_role;
    revoke execute on function public.om_raise_alert(public.om_alert_rule, public.om_alert_severity, uuid, uuid, uuid, uuid, timestamptz, jsonb)
      from service_role;
    revoke execute on function public.om_trim_point_reason() from service_role;
    revoke execute on function public.om_doubtful_point_open(uuid) from service_role;
    revoke execute on function public.om_check_doubtful_point(uuid, uuid) from service_role;
    revoke execute on function public.om_evaluate_visit(uuid) from service_role;
    revoke execute on function public.om_unposted_alerts(uuid, integer) from service_role;
  end if;
end $$;
