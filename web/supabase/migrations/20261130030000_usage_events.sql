-- Usage events: how the residents use the app, so it can be made better.
--
-- Never what they said or typed, nor where they were: an event is its name,
-- numbers, yes/no answers, fixed choices and at most the id of a project. The
-- phone queues them and sends them in batches; the server checks each one
-- against the app's own list before it gets here. Once saved nobody edits or
-- deletes one through the API, and only coordinators and admins read them.
--
-- Kept 180 days. Deleting the older ones is a scheduled job left for a later
-- phase; meanwhile the summaries below only ever read a bounded range.

create table public.usage_events (
  -- Minted on the phone, so an event sent twice over a bad connection is saved once.
  id uuid primary key,
  -- From the session, never from the request: the insert policy holds it to the caller.
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Changes each time the app is opened.
  session_id uuid not null,
  name text not null check (name in ('app_open', 'install_shown', 'install_accepted', 'install_dismissed', 'app_installed', 'location_consent', 'mic_denied', 'checklist_listened', 'audio_recorded', 'photo_added', 'text_saved', 'review_shown', 'report_sent', 'capture_refused', 'notice_acknowledged', 'reminder_opt_in', 'reminder_opened', 'error_shown')),
  props jsonb not null default '{}'
    check (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 2048),
  occurred_at timestamptz not null,
  platform text not null check (platform in ('android', 'ios', 'desktop', 'other')),
  -- Opened from the home-screen icon rather than a browser tab.
  standalone boolean not null,
  app_version text not null check (char_length(app_version) <= 40),
  created_at timestamptz not null default now()
);

-- The summaries read a range of days, per person, and per kind of event.
create index usage_events_occurred_at_idx on public.usage_events (occurred_at);
create index usage_events_user_id_occurred_at_idx on public.usage_events (user_id, occurred_at);
create index usage_events_name_occurred_at_idx on public.usage_events (name, occurred_at);

alter table public.usage_events enable row level security;

-- Only one's own, and only with a time the phone could plausibly hold: not
-- from the future, nor older than the days a phone keeps them unsent.
create policy usage_events_insert on public.usage_events for insert to authenticated
  with check (
    user_id = auth.uid()
    and occurred_at <= public.report_clock() + interval '10 minutes'
    and occurred_at > public.report_clock() - interval '15 days'
  );
-- Not even one's own: the office reads them, the field only writes.
create policy usage_events_select on public.usage_events for select to authenticated
  using (public.is_supervisor());

-- No update or delete policy, and no grant to fall back on either.
revoke update, delete, truncate on public.usage_events from authenticated;
revoke all on public.usage_events from anon;

-- ─── Saving a batch ──────────────────────────────────────────────────────────
-- Saves the events the phone was holding, in the caller's name. It runs with
-- the caller's own rights, so the insert policy above is what decides; it only
-- adds what an insert through the API cannot do here. An event already saved —
-- sent again after its answer got lost — is skipped instead of failing the
-- batch: `on conflict` naming the id would need the right to read the table,
-- which residents do not have, so the conflict is left unnamed. An event
-- outside the policy's window (a phone with a wrong clock) is left out rather
-- than refusing the rest.
--
-- `p_events` items have the keys `id`, `sessionId`, `name`, `props`,
-- `occurredAt`, `platform`, `standalone` and `appVersion`; the server has
-- checked each one against the app's own list. Returns how many were new.
create function public.record_usage_events(p_events jsonb) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamptz := public.report_clock();
  v_inserted integer;
begin
  if jsonb_array_length(p_events) > 100 then
    raise exception 'Demasiados eventos en un solo envío.' using errcode = '22023';
  end if;

  insert into public.usage_events (id, session_id, name, props, occurred_at, platform, standalone, app_version)
  select
    (item ->> 'id')::uuid,
    (item ->> 'sessionId')::uuid,
    item ->> 'name',
    coalesce(item -> 'props', '{}'),
    (item ->> 'occurredAt')::timestamptz,
    item ->> 'platform',
    (item ->> 'standalone')::boolean,
    item ->> 'appVersion'
  from jsonb_array_elements(p_events) as t (item)
  where (item ->> 'occurredAt')::timestamptz <= v_now + interval '10 minutes'
    and (item ->> 'occurredAt')::timestamptz > v_now - interval '15 days'
  on conflict do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke execute on function public.record_usage_events(jsonb) from public, anon;
grant execute on function public.record_usage_events(jsonb) to authenticated;

-- ─── Reading the props ───────────────────────────────────────────────────────
-- A number from an event's props, or null when it is missing or not a number.
-- The server only lets well-formed events through, but a resident could write
-- one by hand with their own session; a bad value must not break the summary.
create function public.usage_number(p_props jsonb, p_key text) returns numeric
language sql immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_props -> p_key) = 'number' then (p_props ->> p_key)::numeric end
$$;

-- Only the summaries below use it.
revoke execute on function public.usage_number(jsonb, text) from public, anon, authenticated;

-- ─── What the office reads ───────────────────────────────────────────────────
-- Both take a range of Colombian days, both ends included, of at most 92 days,
-- and count residents only: the office's own use is recorded but these
-- numbers are about the field.
--
-- Definer rights because who is a resident, and their name, live in auth.users.

-- The residents' use of the app over the range, in one row. Percentages are
-- whole numbers from 0 to 100, null when there was nothing to count.
create function public.usage_summary(p_from date, p_to date)
returns table (
  active_users integer,
  installed_users integer,
  reports_sent integer,
  median_seconds_to_send integer,
  pct_sent_with_missing integer,
  pct_inaudible_reviews integer,
  mic_denied_users integer,
  offline_sends integer,
  install_prompts_shown integer,
  install_accepted integer,
  reminder_opt_ins integer
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_from timestamptz := p_from::timestamp at time zone 'America/Bogota';
  v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Bogota';
begin
  if not public.is_supervisor() then
    raise exception 'Solo coordinadores y administradores ven el uso de la app.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then
    raise exception 'Rango de fechas inválido.' using errcode = '22023';
  end if;

  return query
  select
    count(distinct e.user_id)::integer,
    (count(distinct e.user_id) filter (where e.standalone))::integer,
    (count(*) filter (where e.name = 'report_sent'))::integer,
    round(
      percentile_cont(0.5) within group (
        order by public.usage_number(e.props, 'secondsFromFirstCapture')
      ) filter (where e.name = 'report_sent')
    )::integer,
    round(
      100.0 * count(*) filter (
        where e.name = 'report_sent' and e.props @> '{"reviewed": true}'
          and public.usage_number(e.props, 'missing') > 0
      )
      / nullif(count(*) filter (where e.name = 'report_sent' and e.props @> '{"reviewed": true}'), 0)
    )::integer,
    round(
      100.0 * count(*) filter (where e.name = 'review_shown' and e.props @> '{"inaudible": true}')
      / nullif(count(*) filter (where e.name = 'review_shown'), 0)
    )::integer,
    (count(distinct e.user_id) filter (where e.name = 'mic_denied'))::integer,
    (count(*) filter (where e.name = 'report_sent' and e.props @> '{"online": false}'))::integer,
    (count(*) filter (where e.name = 'install_shown'))::integer,
    (count(*) filter (where e.name = 'install_accepted'))::integer,
    (count(*) filter (where e.name = 'reminder_opt_in' and e.props @> '{"accepted": true}'))::integer
  from public.usage_events e
  join auth.users u on u.id = e.user_id
  where e.occurred_at >= v_from and e.occurred_at < v_to
    and u.raw_app_meta_data ->> 'role' = 'residente';
end;
$$;

revoke execute on function public.usage_summary(date, date) from public, anon;
grant execute on function public.usage_summary(date, date) to authenticated;

-- Each resident's use of the app over the range — every resident, also those
-- who never opened it, who are the ones to call. The last opening, whether it
-- was ever installed and the device look back past the start of the range:
-- someone who has not opened it this week still had a last time.
--
-- The name is the one an admin set, else the part of the email before the @.
-- Most recently used first.
create function public.usage_by_user(p_from date, p_to date)
returns table (
  user_id uuid,
  full_name text,
  last_open_at timestamptz,
  opens integer,
  reports_sent integer,
  median_seconds_to_send integer,
  missing_rate integer,
  installed boolean,
  platform text
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_from timestamptz := p_from::timestamp at time zone 'America/Bogota';
  v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Bogota';
begin
  if not public.is_supervisor() then
    raise exception 'Solo coordinadores y administradores ven el uso de la app.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then
    raise exception 'Rango de fechas inválido.' using errcode = '22023';
  end if;

  return query
  select
    u.id,
    who.name,
    last_open.occurred_at,
    period.opens,
    period.reports_sent,
    period.median_seconds,
    period.missing_rate,
    ever.installed,
    latest.platform
  from auth.users u
  cross join lateral (
    select coalesce(
      nullif(u.raw_app_meta_data ->> 'name', ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Residente'
    ) as name
  ) who
  cross join lateral (
    select
      (count(*) filter (where e.name = 'app_open'))::integer as opens,
      (count(*) filter (where e.name = 'report_sent'))::integer as reports_sent,
      round(
        percentile_cont(0.5) within group (
          order by public.usage_number(e.props, 'secondsFromFirstCapture')
        ) filter (where e.name = 'report_sent')
      )::integer as median_seconds,
      round(
        100.0 * count(*) filter (
          where e.name = 'report_sent' and e.props @> '{"reviewed": true}'
            and public.usage_number(e.props, 'missing') > 0
        )
        / nullif(count(*) filter (where e.name = 'report_sent' and e.props @> '{"reviewed": true}'), 0)
      )::integer as missing_rate
    from public.usage_events e
    where e.user_id = u.id and e.occurred_at >= v_from and e.occurred_at < v_to
  ) period
  left join lateral (
    select e.occurred_at
    from public.usage_events e
    where e.user_id = u.id and e.name = 'app_open' and e.occurred_at < v_to
    order by e.occurred_at desc
    limit 1
  ) last_open on true
  left join lateral (
    select e.platform
    from public.usage_events e
    where e.user_id = u.id and e.occurred_at < v_to
    order by e.occurred_at desc
    limit 1
  ) latest on true
  cross join lateral (
    select exists (
      select 1 from public.usage_events e
      where e.user_id = u.id and e.standalone and e.occurred_at < v_to
    ) as installed
  ) ever
  where u.raw_app_meta_data ->> 'role' = 'residente'
  order by last_open.occurred_at desc nulls last, who.name;
end;
$$;

revoke execute on function public.usage_by_user(date, date) from public, anon;
grant execute on function public.usage_by_user(date, date) to authenticated;
