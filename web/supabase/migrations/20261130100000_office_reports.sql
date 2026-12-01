-- The office report: on Mondays, Wednesdays and Fridays the project engineers
-- and the regional leaders tell the projects what moved in the office —
-- payments, purchases, the grid connection — by audio or by text. It reaches
-- whoever works on the chosen projects, in the app, and each project's Discord
-- thread.
--
-- It rides on the notices: a notice now has a kind (`aviso` or
-- `reporte_oficina`), may carry an audio, and records where it went out on
-- Discord. Regional leaders send too, only to the projects of their regions,
-- and read back only what they sent. A notice reaches whoever has an
-- assignment in force on the project, of whatever role — no longer
-- project_members.
--
-- Only adds, or replaces keeping signature and shape: the code deployed before
-- this migration keeps sending (send_notice, untouched), listing
-- (notice_status) and notifying (notice_push_targets) exactly as it did.

-- ─── Who sends ───────────────────────────────────────────────────────────────

-- The office: whoever reads every project, and the regional leaders.
create function public.can_send_notices() returns boolean
language sql stable
set search_path = ''
as $$
  select public.jwt_role() in ('admin', 'coordinador', 'calidad', 'lider_regional')
$$;

-- ─── What a notice is now ────────────────────────────────────────────────────

create type public.notice_kind as enum ('aviso', 'reporte_oficina');

-- The old app's notices, and send_notice's, are all `aviso`.
alter table public.notices
  add column kind public.notice_kind not null default 'aviso',
  -- `<id>.<ext>` in the notice-media bucket: each audio belongs to one office report.
  add column audio_path text unique,
  add constraint notices_audio_path_of_report check (
    audio_path is null
    or (kind = 'reporte_oficina' and audio_path ~ ('^' || id::text || '\.(webm|m4a|ogg|mp3)$'))
  );

-- An office report tells a week: longer than an aviso. One statement, so the
-- table is never without a limit.
alter table public.notices
  drop constraint notices_body_check,
  add constraint notices_body_length check (
    char_length(body) between 1 and case kind when 'reporte_oficina' then 4000 else 500 end
  );

-- Who already sent today's office report, and each sender's own list.
create index notices_created_by_kind_created_at_idx on public.notices (created_by, kind, created_at);

-- Whether the notice goes to this project's Discord thread: only what
-- post_notice saves. Everything sent before this migration — and whatever the
-- code deployed before it still sends through send_notice — stays false, so a
-- week-old aviso is never offered for Discord, nor posted there.
alter table public.notice_projects
  add column discord_expected boolean not null default false,
  -- The message the project's thread got; null until it went out.
  add column discord_message_id text check (discord_message_id ~ '^[0-9]+$');

-- Its sender reads it too: a regional leader does not read every notice.
-- Altered in place: no instant without a policy.
alter policy notices_select on public.notices
  using (
    public.is_supervisor()
    or created_by = auth.uid()
    or exists (
      select 1 from public.notice_recipients r
      where r.notice_id = notices.id and r.user_id = auth.uid()
    )
  );

-- ─── The audio ───────────────────────────────────────────────────────────────
-- Private bucket. Files at `<notice_id>.<ext>`, written by the office before
-- the report is saved (an audio that did not go up leaves no report behind),
-- and read by whoever received the report, its sender and the supervisors.
-- No update or delete policy: a stored audio is never replaced.

insert into storage.buckets (id, name, public)
values ('notice-media', 'notice-media', false)
on conflict (id) do nothing;
-- A bucket of that name made earlier by hand, maybe public, is not left that
-- way: it becomes private here, and its files are served only by the policies
-- below.
update storage.buckets set public = false where id = 'notice-media';

create policy notice_media_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'notice-media'
    and public.can_send_notices()
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webm|m4a|ogg|mp3)$'
  );

-- Its uploader (`owner_id`, set by Storage from the session) reads it from the
-- moment it is stored: Storage reads back what it just wrote.
create policy notice_media_objects_select on storage.objects for select to authenticated
  using (
    bucket_id = 'notice-media'
    and (
      public.is_supervisor()
      or owner_id = auth.uid()::text
      or exists (
        select 1 from public.notices n
        where n.audio_path = objects.name
          and (
            n.created_by = auth.uid()
            or exists (
              select 1 from public.notice_recipients r
              where r.notice_id = n.id and r.user_id = auth.uid()
            )
          )
      )
    )
  );

-- ─── Who a notice would reach ────────────────────────────────────────────────
-- Same signature and shape. For whoever sends: every active project for a
-- supervisor, those of her regions for a regional leader. The people are
-- whoever has an assignment in force there, of whatever role — a leader or an
-- admin who works on a project receives what goes to it — except the caller:
-- nobody receives, nor is notified of, her own notice.
create or replace function public.notice_audience()
returns table (project_id uuid, name text, in_all boolean, resident_ids uuid[])
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_send_notices() then
    raise exception 'Solo la oficina envía avisos.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.name,
    not p.is_test,
    coalesce(array_agg(a.user_id order by a.user_id) filter (where a.user_id is not null), '{}')
  from public.projects p
  left join public.project_assignments a
    on a.project_id = p.id and a.ended_at is null and a.user_id is distinct from auth.uid()
  where p.active and (public.is_supervisor() or public.leads_region(p.region))
  group by p.id
  order by p.name;
end;
$$;

-- ─── Sending ─────────────────────────────────────────────────────────────────
-- Saves a notice or an office report with its recipients, fixed now. The id
-- comes from the sender's screen: the same id again — a double tap, a retry
-- after a lost answer — saves nothing and answers with what was saved
-- (`created` false), so nothing goes out twice. `p_project_ids` null is
-- «Todos», for supervisors and for avisos only. Every project must be one the
-- sender may send to. An aviso nobody would receive is refused; an office
-- report is not, because it also goes to each project's Discord thread.
create function public.post_notice(
  p_id uuid,
  p_kind public.notice_kind,
  p_body text,
  p_project_ids uuid[],
  p_audio_path text
)
returns table (notice_id uuid, author_name text, recipients integer, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_notice public.notices;
  v_allowed uuid[];
  v_recipients integer;
begin
  if not public.can_send_notices() then
    raise exception 'Solo la oficina envía avisos.' using errcode = '42501';
  end if;
  if p_id is null or p_kind is null then
    raise exception 'Falta el aviso.' using errcode = '22023';
  end if;

  -- The same id twice at once: the second waits here, then finds the first.
  perform pg_advisory_xact_lock(hashtextextended('notices:' || p_id::text, 0));

  select * into v_notice from public.notices n where n.id = p_id;
  if found then
    if v_notice.created_by is distinct from auth.uid() then
      raise exception 'Ese aviso no es tuyo.' using errcode = '42501';
    end if;
    return query
    select
      v_notice.id,
      v_notice.author_name,
      (select count(*)::integer from public.notice_recipients r where r.notice_id = v_notice.id),
      false;
    return;
  end if;

  if p_project_ids is null and not public.is_supervisor() then
    raise exception 'Solo puedes enviar a las obras de tu regional.' using errcode = '42501';
  end if;
  if (p_project_ids is null and p_kind = 'reporte_oficina') or cardinality(p_project_ids) = 0 then
    raise exception 'Elige al menos una obra.' using errcode = '22023';
  end if;

  select coalesce(array_agg(a.project_id), '{}') into v_allowed from public.notice_audience() a;
  if exists (
    select 1 from unnest(p_project_ids) as chosen (id)
    where chosen.id is null or not (chosen.id = any (v_allowed))
  ) then
    raise exception 'No puedes enviar a esa obra.' using errcode = '42501';
  end if;

  if p_audio_path is not null and (
    p_kind <> 'reporte_oficina'
    or p_audio_path !~ ('^' || p_id::text || '\.(webm|m4a|ogg|mp3)$')
  ) then
    raise exception 'Ese audio no es de este reporte.' using errcode = '22023';
  end if;

  insert into public.notices (id, created_by, author_name, body, all_projects, kind, audio_path)
  values (
    p_id,
    auth.uid(),
    left(public.author_display_name(), 120),
    btrim(p_body, E' \t\r\n'),
    p_project_ids is null,
    p_kind,
    p_audio_path
  )
  returning * into v_notice;

  -- Each chosen project's thread is to get it.
  insert into public.notice_projects (notice_id, project_id, discord_expected)
  select distinct v_notice.id, chosen.id, true
  from unnest(p_project_ids) as chosen (id);

  -- notice_audience leaves the sender out: she is never her own recipient.
  insert into public.notice_recipients (notice_id, user_id)
  select distinct v_notice.id, person.id
  from public.notice_audience() a
  cross join lateral unnest(a.resident_ids) as person (id)
  where (p_project_ids is null and a.in_all) or a.project_id = any (p_project_ids);

  get diagnostics v_recipients = row_count;
  if v_recipients = 0 and p_kind = 'aviso' then
    raise exception 'Nadie recibiría este aviso: esas obras no tienen a nadie asignado.'
      using errcode = '22023';
  end if;

  return query select v_notice.id, v_notice.author_name, v_recipients, true;
end;
$$;

revoke execute on function public.post_notice(uuid, public.notice_kind, text, uuid[], text) from public, anon;
grant execute on function public.post_notice(uuid, public.notice_kind, text, uuid[], text) to authenticated;

-- Records the message a project's thread got for a notice. Only its sender,
-- while she sends notices, and only where the notice was to go to Discord; the
-- first one stays — a retry that gets the same message back changes nothing.
create function public.mark_notice_posted(p_notice_id uuid, p_project_id uuid, p_message_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (
    public.can_send_notices()
    and exists (
      select 1 from public.notices n where n.id = p_notice_id and n.created_by = auth.uid()
    )
  ) then
    raise exception 'Solo quien envió el aviso registra dónde salió.' using errcode = '42501';
  end if;
  if p_message_id is null or p_message_id !~ '^[0-9]+$' then
    raise exception 'Ese no es un mensaje de Discord.' using errcode = '22023';
  end if;

  update public.notice_projects
  set discord_message_id = p_message_id
  where notice_id = p_notice_id
    and project_id = p_project_id
    and discord_expected
    and discord_message_id is null;
end;
$$;

revoke execute on function public.mark_notice_posted(uuid, uuid, text) from public, anon;
grant execute on function public.mark_notice_posted(uuid, uuid, text) to authenticated;

-- ─── Notifying ───────────────────────────────────────────────────────────────
-- Same signature and shape: the phones of a notice's recipients, for whoever
-- sent it while she sends notices.
create or replace function public.notice_push_targets(p_notice_id uuid)
returns table (endpoint text, p256dh text, auth text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (
    public.can_send_notices()
    and exists (
      select 1 from public.notices n where n.id = p_notice_id and n.created_by = auth.uid()
    )
  ) then
    raise exception 'Solo quien envió el aviso puede avisar a sus destinatarios.' using errcode = '42501';
  end if;

  return query
  select s.endpoint, s.p256dh, s.auth
  from public.notice_recipients r
  join public.push_subscriptions s on s.user_id = r.user_id
  where r.notice_id = p_notice_id
  order by s.created_at;
end;
$$;

-- Same signature: a regional leader cleans up after her own notices' pushes
-- too. Still only the phones of people she sent a notice to.
create or replace function public.forget_push_subscription(p_endpoint text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Who may clean up after a push.
  if not (
    public.is_reminder_bot()
    or (
      public.can_send_notices()
      and exists (
        select 1
        from public.push_subscriptions s
        join public.notice_recipients r on r.user_id = s.user_id
        join public.notices n on n.id = r.notice_id
        where s.endpoint = p_endpoint and n.created_by = auth.uid()
      )
    )
  ) then
    raise exception 'Solo quien envía notificaciones puede olvidar una suscripción.' using errcode = '42501';
  end if;

  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;

-- ─── What the office sees ────────────────────────────────────────────────────
-- Same signature and shape. A supervisor sees every notice, as before; a
-- regional leader only those she sent.
create or replace function public.notice_status(p_limit integer)
returns table (
  id uuid,
  author_name text,
  body text,
  created_at timestamptz,
  recipients integer,
  read integer
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_send_notices() then
    raise exception 'Solo la oficina ve las lecturas.' using errcode = '42501';
  end if;

  return query
  select
    n.id,
    n.author_name,
    n.body,
    n.created_at,
    count(r.user_id)::integer,
    count(r.read_at)::integer
  from public.notices n
  left join public.notice_recipients r on r.notice_id = n.id
  where public.is_supervisor() or n.created_by = auth.uid()
  group by n.id
  order by n.created_at desc
  limit least(greatest(p_limit, 1), 200);
end;
$$;

-- Same signature and shape: who has not confirmed a notice, for a supervisor
-- or for the regional leader who sent it.
create or replace function public.notice_unread(p_notice_id uuid)
returns table (name text)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (
    public.can_send_notices()
    and (
      public.is_supervisor()
      or exists (
        select 1 from public.notices n where n.id = p_notice_id and n.created_by = auth.uid()
      )
    )
  ) then
    raise exception 'Solo ves las lecturas de los avisos que enviaste.' using errcode = '42501';
  end if;

  return query
  select who.name
  from public.notice_recipients r
  join auth.users u on u.id = r.user_id
  cross join lateral (
    select coalesce(
      nullif(u.raw_app_meta_data ->> 'name', ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Residente'
    ) as name
  ) who
  where r.notice_id = p_notice_id and r.read_at is null
  order by who.name;
end;
$$;
