-- Acceso por cédula: people, claims and approval (acceso-por-cedula §A, §B, §E; task S1).
--
-- The account of a phone is an anonymous Supabase account that has no role, so it can do nothing. It claims a
-- person with a cédula (only the server's HMAC of it arrives here; the digits are never in the database), the
-- resident of the project approves a storekeeper with one tap, and the office approves residents and SST. Nobody
-- approves her own claim, and no role of the office can ever come out of a claim.
--
-- HOW THE ROLE REACHES THE POLICIES. Nothing here writes `auth.users`: a definer function able to write
-- `raw_app_meta_data` would turn any bug of it into «any user makes herself admin». The approved role lives in
-- `people.role` (a column of the type `claimable_role`, three values, so no role of the office fits in it), and
-- `jwt_role()` — the one place every policy and function reads the role from — answers «the claim of the token
-- first, else the approved role of `auth.uid()`». An operator's account is exactly as it was; an approved one
-- has its role the moment the approval commits, with no token to refresh. The functions that read the role of
-- `auth.users` directly (listings, reminders, ranking) do not see an approved account: see the S1 report.
--
-- The claims never tell the one who makes them anything about the cédula: they are not readable by their author,
-- `claim_account` does the same lookups and the same insert whether the cédula is known or not, and only the
-- approvers' list says «esta cédula ya tiene un teléfono». No API role reads a digest, by column.
--
-- Three writers that needed no role (location pings, usage events, push subscriptions) now do: with the anonymous
-- sign-up open to the internet, anyone could fill them. A role-less account is refused there by a trigger.
--
-- Additive: new tables, types and functions; `jwt_role` and `author_display_name` are replaced keeping their
-- signature and their answer for everyone who had a token role. Run it in its own transaction
-- (`begin; <this file>; commit;`) after 20261202090000; its first statement sets `lock_timeout` for it. (Run
-- outside a transaction, as the local test does, that statement only warns.) It locks nothing but catalogs and,
-- for an instant, the three tables that gain a trigger.

set local lock_timeout = '3s';

-- ─── Types ───────────────────────────────────────────────────────────────────

create type public.person_status as enum ('activo', 'retirado');
-- The roles a claim can end in. The ones of the office are not here, nor can they be added by a function: they are
-- put by the operator, as before. `trabajador` and `vigilante` enter with their consumer.
create type public.claimable_role as enum ('residente', 'sst', 'almacenista');
create type public.claim_kind as enum ('nuevo', 'cambio_de_telefono', 'traslado');
create type public.claim_status as enum ('pendiente', 'aprobada', 'rechazada');
-- What `claim_account` answers: the phone is told these and nothing more.
create type public.claim_outcome as enum (
  'recibido', 'obra_desconocida', 'consentimiento_no_publicado', 'solicitud_pendiente',
  'demasiadas_solicitudes', 'demasiados_codigos'
);
create type public.account_status as enum ('sin_reclamar', 'pendiente', 'activa', 'rechazada', 'desactivada');

-- ─── Tables ──────────────────────────────────────────────────────────────────

-- A person, created when someone approves her. One per cédula digest, one per account.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 3 and 120),
  -- HMAC-SHA256(the server's pepper, digits only). The database never sees the cédula.
  cedula_hmac text not null unique check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  cedula_last4 text not null check (cedula_last4 ~ '^[0-9]{4}$'),
  company text not null check (char_length(company) between 1 and 80),
  -- The role of the account of this person: what `jwt_role()` falls back on. Only `approve_claim` writes it.
  role public.claimable_role not null,
  user_id uuid unique references auth.users (id) on delete restrict,
  status public.person_status not null default 'activo',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  retired_by uuid references auth.users (id),
  constraint people_retired_check check ((status = 'retirado') = (retired_at is not null))
);
create index people_created_by_idx on public.people (created_by);
create index people_retired_by_idx on public.people (retired_by);

-- The text the person agrees to when she claims; a row enters in its own migration when legal approves it.
create table public.account_consent_versions (
  version text primary key check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now()
);

create table public.project_join_codes (
  project_id uuid primary key references public.projects (id),
  code text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{6}$'),
  rotated_at timestamptz not null default now(),
  rotated_by uuid references auth.users (id)
);
create index project_join_codes_rotated_by_idx on public.project_join_codes (rotated_by);

create table public.account_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  project_id uuid not null references public.projects (id),
  -- What the phone sent to find the project, when it was not the code.
  solarverso_id integer,
  requested_role public.claimable_role not null,
  kind public.claim_kind not null,
  cedula_hmac text not null check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  cedula_last4 text not null check (cedula_last4 ~ '^[0-9]{4}$'),
  claimed_name text not null check (char_length(claimed_name) between 3 and 120),
  company text not null check (char_length(company) between 1 and 80),
  -- The person this cédula already is, if any. Never shown to the one who claims.
  person_id uuid references public.people (id),
  consent_version text not null references public.account_consent_versions (version),
  -- The project already had 25 pending: this one waits for the office, and the resident does not see it.
  held_for_office boolean not null default false,
  status public.claim_status not null default 'pendiente',
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decided_role public.claimable_role,
  constraint account_claims_decided_check check (
    (status = 'pendiente') = (decided_at is null) and (status = 'pendiente') = (decided_by is null)
  ),
  constraint account_claims_role_check check ((status = 'aprobada') = (decided_role is not null))
);
-- One pending claim per account.
create unique index account_claims_one_pending_idx on public.account_claims (user_id) where status = 'pendiente';
create index account_claims_project_pending_idx on public.account_claims (project_id, created_at) where status = 'pendiente';
-- The daily limit, and the account's last word.
create index account_claims_user_created_idx on public.account_claims (user_id, created_at desc);
create index account_claims_cedula_idx on public.account_claims (cedula_hmac);
create index account_claims_person_idx on public.account_claims (person_id);
create index account_claims_decided_by_idx on public.account_claims (decided_by);
create index account_claims_consent_idx on public.account_claims (consent_version);

-- Every decision, as it was taken: who, when, what. Nobody rewrites it.
create table public.claim_decisions (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.account_claims (id),
  decision public.claim_status not null check (decision <> 'pendiente'),
  decided_by uuid not null references auth.users (id),
  decided_role public.claimable_role,
  -- In a phone change, the account that lost the link.
  previous_user_id uuid references auth.users (id),
  decided_at timestamptz not null default now(),
  constraint claim_decisions_role_check check ((decision = 'aprobada') = (decided_role is not null))
);
create index claim_decisions_claim_idx on public.claim_decisions (claim_id);
-- Also the approver's rate: twenty decisions a minute.
create index claim_decisions_decided_by_idx on public.claim_decisions (decided_by, decided_at desc);
create index claim_decisions_previous_user_idx on public.claim_decisions (previous_user_id);

-- Codes of a project that an account tried and that were no project's: five a day per account, so a code is
-- not guessed. Nobody reads them.
create table public.claim_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index claim_attempts_user_created_idx on public.claim_attempts (user_id, created_at desc);

-- ─── Privileges and policies ─────────────────────────────────────────────────
-- Nobody writes a table: every write goes through a function. Nobody reads a digest: the columns that hold one
-- are left out of the grant, so not even the office reads them by `select`. The one who claims reads nothing of
-- the claims (it would tell her whether the cédula has a phone); the office reads them.

alter table public.people enable row level security;
alter table public.account_consent_versions enable row level security;
alter table public.project_join_codes enable row level security;
alter table public.account_claims enable row level security;
alter table public.claim_decisions enable row level security;
alter table public.claim_attempts enable row level security;

revoke all on public.people, public.account_consent_versions, public.project_join_codes, public.account_claims,
  public.claim_decisions, public.claim_attempts from anon, authenticated;

grant select (id, full_name, cedula_last4, company, role, user_id, status, created_by, created_at, retired_at, retired_by)
  on public.people to authenticated;
grant select (id, user_id, project_id, solarverso_id, requested_role, kind, cedula_last4, claimed_name, company, person_id,
              consent_version, held_for_office, status, created_at, decided_by, decided_at, decided_role)
  on public.account_claims to authenticated;
grant select on public.claim_decisions, public.project_join_codes, public.account_consent_versions to authenticated;

create policy people_select on public.people for select to authenticated using (public.is_admin());
create policy account_claims_select on public.account_claims for select to authenticated using (public.is_admin());
create policy claim_decisions_select on public.claim_decisions for select to authenticated using (public.is_admin());
create policy project_join_codes_select on public.project_join_codes for select to authenticated
  using (public.is_admin() or (public.jwt_role() = 'residente' and public.is_project_member(project_id)));
-- A published text, with no personal data: any account may read which version is current.
create policy account_consent_versions_select on public.account_consent_versions for select to authenticated using (true);

-- (Where the role does not exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.claim_decisions from service_role;
  end if;
end $$;

-- ─── What is never rewritten ─────────────────────────────────────────────────

create function public.claim_decisions_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Las decisiones sobre reclamos solo se agregan: no se cambian ni se borran.';
end;
$$;

revoke execute on function public.claim_decisions_append_only() from public, anon, authenticated;

create trigger claim_decisions_append_only
  before update or delete on public.claim_decisions
  for each row execute function public.claim_decisions_append_only();
create trigger claim_decisions_no_truncate
  before truncate on public.claim_decisions
  for each statement execute function public.claim_decisions_append_only();

-- A claim changes once, from pending to decided, and only in the columns of the decision.
create function public.account_claims_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Los reclamos no se borran.';
  end if;
  if old.status <> 'pendiente' or new.status = 'pendiente'
     or (to_jsonb(new) - 'status' - 'decided_by' - 'decided_at' - 'decided_role')
        is distinct from (to_jsonb(old) - 'status' - 'decided_by' - 'decided_at' - 'decided_role') then
    raise exception 'Un reclamo solo pasa una vez de pendiente a decidido, y no cambia más.';
  end if;
  return new;
end;
$$;

revoke execute on function public.account_claims_guard() from public, anon, authenticated;

create trigger account_claims_guard
  before update or delete on public.account_claims
  for each row execute function public.account_claims_guard();
create trigger account_claims_no_truncate
  before truncate on public.account_claims
  for each statement execute function public.account_claims_guard();

-- A person is retired, never deleted, and her cédula digest never changes.
create function public.people_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' or new.cedula_hmac is distinct from old.cedula_hmac or new.id is distinct from old.id then
    raise exception 'Una persona no se borra ni cambia su cédula: se retira.';
  end if;
  return new;
end;
$$;

revoke execute on function public.people_guard() from public, anon, authenticated;

create trigger people_guard
  before update or delete on public.people
  for each row execute function public.people_guard();
create trigger people_no_truncate
  before truncate on public.people
  for each statement execute function public.people_guard();

-- Whoever stops being the owner of an account's role (retired, moved to another phone, no longer tied to it)
-- stops working on her project in the same statement. The policies that read a project ask for the assignment
-- and not for the role, so an assignment left behind would keep her reading what she can no longer report on.
-- Definer rights: the assignments take no writes from the API.
create function public.people_end_assignments() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id is not null
     and ((old.status = 'activo' and new.status = 'retirado') or new.user_id is distinct from old.user_id) then
    perform pg_advisory_xact_lock(hashtextextended('project_assignments:' || old.user_id::text, 0));
    update public.project_assignments set ended_at = now(), ended_by = auth.uid()
    where user_id = old.user_id and ended_at is null;
  end if;
  return null;
end;
$$;

revoke execute on function public.people_end_assignments() from public, anon, authenticated;

create trigger people_end_assignments
  after update on public.people
  for each row execute function public.people_end_assignments();

-- ─── The role of an account ──────────────────────────────────────────────────

-- The role approved for the caller's account, if its person is active. Definer rights: `people` is read by the
-- office alone, and this answers only about `auth.uid()`. Open to every role on purpose: the helpers a visitor may
-- already call (`has_app_role`, `is_admin`…) lead here, and for a visitor with no session it answers null.
create function public.approved_role() returns text
language sql stable
security definer
set search_path = ''
as $$
  select p.role::text from public.people p where p.user_id = auth.uid() and p.status = 'activo'
$$;

-- The name the approver saw, for what the account writes when its token carries no name.
create function public.approved_name() returns text
language sql stable
security definer
set search_path = ''
as $$
  select p.full_name from public.people p where p.user_id = auth.uid() and p.status = 'activo'
$$;

-- THE ONE PLACE the role is read from. The claim of the token first (the operator's: `app_metadata.role`, which
-- only the operator writes), and only when the token has none, the approved role of the account. An empty claim is
-- no claim. Short-circuits: whoever has a token role never touches `people`.
create or replace function public.jwt_role() returns text
language sql stable
set search_path = ''
as $$
  select coalesce(nullif(auth.jwt() -> 'app_metadata' ->> 'role', ''), public.approved_role(), '')
$$;

-- The name of the author of a report: the token's, else the approved person's, else the part of the email before
-- the @ (never the whole address, which would end up in Discord), else «Residente».
create or replace function public.author_display_name() returns text
language sql stable
set search_path = ''
as $$
  select coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'name', ''),
    public.approved_name(),
    nullif(split_part(auth.jwt() ->> 'email', '@', 1), ''),
    'Residente'
  )
$$;

-- May still send reports there, as before, with the role the app asks for now: the grace of 15 days after an
-- assignment ends is for whoever still has a role, not for a person who was retired (it would have kept her reading
-- the project's files and its row for two weeks). Same signature and same answer for everyone who has a role.
create or replace function public.can_report_in(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select public.has_app_role() and exists (
    select 1 from public.project_assignments a
    where a.project_id = p_project_id
      and a.user_id = auth.uid()
      and (a.ended_at is null or a.ended_at > public.report_clock() - interval '15 days')
  )
$$;

-- What the server asks to tell the client who this is: the role as the policies read it, which is the token's or
-- the approved one.
create function public.my_role() returns text
language sql stable
set search_path = ''
as $$
  select public.jwt_role()
$$;

revoke execute on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

-- ─── Who writes without a role ───────────────────────────────────────────────
-- The anonymous sign-up gives every phone a session. Three writers needed none: a session with no role is refused
-- there now, whichever way it arrives (the function, or the table's own policy). Rows written by the migrations'
-- owner or a job with no session (`auth.uid()` null) are not affected.

create function public.require_app_role_to_write() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.has_app_role() then
    raise exception 'Esta cuenta no tiene permiso para guardar esto.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.require_app_role_to_write() from public, anon, authenticated;

create trigger location_pings_require_role before insert on public.location_pings
  for each row execute function public.require_app_role_to_write();
create trigger usage_events_require_role before insert on public.usage_events
  for each row execute function public.require_app_role_to_write();
create trigger push_subscriptions_require_role before insert on public.push_subscriptions
  for each row execute function public.require_app_role_to_write();

-- ─── A legacy function that answered anyone ──────────────────────────────────
-- `reporting_ranking` (replaced by `weekly_compliance`, dropped by 20261130130000, which may still be waiting in
-- production) is a definer function with no guard of its own: it returned the name and the counts of every resident to
-- any session. With the anonymous sign-up that is every phone. Nothing of the current app calls it. (Where the clean-up
-- already dropped it, there is nothing to revoke.)
do $$
begin
  if to_regprocedure('public.reporting_ranking(date)') is not null then
    revoke execute on function public.reporting_ranking(date) from authenticated;
  end if;
end $$;

-- ─── Inner helpers ───────────────────────────────────────────────────────────

-- Whether the caller may give that role at that project: the office gives the three; a resident only almacenista,
-- at her project, and never one that waits for the office. Everyone else, none. `lider_regional` is not here: the
-- document does not say she approves, and the restrictive reading wins.
create function public.claim_decider_ok(p_project_id uuid, p_role public.claimable_role, p_held boolean)
returns boolean
language sql stable
set search_path = ''
as $$
  select case public.jwt_role()
    when 'admin' then true
    when 'residente' then p_role = 'almacenista' and not p_held and public.is_project_member(p_project_id)
    else false
  end
$$;

revoke execute on function public.claim_decider_ok(uuid, public.claimable_role, boolean) from public, anon, authenticated;

-- Whether the caller may even see (and so reject) a pending claim.
create function public.claim_visible_ok(p_project_id uuid, p_held boolean) returns boolean
language sql stable
set search_path = ''
as $$
  select case public.jwt_role()
    when 'admin' then true
    when 'residente' then not p_held and public.is_project_member(p_project_id)
    else false
  end
$$;

revoke execute on function public.claim_visible_ok(uuid, boolean) from public, anon, authenticated;

-- Twenty decisions a minute per approver: a script cannot approve a crowd. Serialized per approver.
create function public.check_decider_rate() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('claim_decisions:' || auth.uid()::text, 0));
  if (select count(*) from public.claim_decisions d
      where d.decided_by = auth.uid() and d.decided_at > clock_timestamp() - interval '1 minute') >= 20 then
    raise exception 'Estás decidiendo muy rápido. Espera un minuto.' using errcode = '54000';
  end if;
end;
$$;

revoke execute on function public.check_decider_rate() from public, anon, authenticated;

-- A code of six characters from 32 that cannot be mistaken (no 0, O, 1 or I), from the database's own strong
-- random: 32 divides 256, so every character is equally likely.
create function public.new_join_code() returns text
language sql volatile
security definer
set search_path = ''
as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + (get_byte(b.bytes, i) % 32), 1), '' order by i)
  from (select uuid_send(gen_random_uuid()) as bytes) b, generate_series(0, 5) as i
$$;

revoke execute on function public.new_join_code() from public, anon, authenticated;

-- ─── The account's own functions ─────────────────────────────────────────────

-- Where the account stands. `activa` when it has a role (a token's or an approved one); then, from what the
-- database knows about this account alone: its person retired or moved to another phone, a claim waiting, the
-- last one rejected, or nothing yet.
create function public.my_account_status() returns public.account_status
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_person public.people;
begin
  if v_uid is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  if public.jwt_role() <> '' then
    return 'activa';
  end if;
  select * into v_person from public.people p where p.user_id = v_uid;
  if found then
    return 'desactivada';
  end if;
  if exists (select 1 from public.claim_decisions d where d.previous_user_id = v_uid) then
    return 'desactivada';
  end if;
  if exists (select 1 from public.account_claims c where c.user_id = v_uid and c.status = 'pendiente') then
    return 'pendiente';
  end if;
  if (select c.status from public.account_claims c where c.user_id = v_uid order by c.created_at desc, c.id limit 1) = 'rechazada' then
    return 'rechazada';
  end if;
  return 'sin_reclamar';
end;
$$;

revoke execute on function public.my_account_status() from public, anon;
grant execute on function public.my_account_status() to authenticated;

-- The claim. The server sends the digest of the cédula, never the cédula; the project comes from the code of the
-- project or from the id the place chosen in the attendance has in Solarverso (the code wins when both come).
-- It answers an outcome instead of raising for what the phone must be told, so that a wrong code is counted: an
-- error would roll the count back. Whether the cédula exists, or has a phone, is never said: the same lookups, the
-- same insert, the same answer. Serialized per account.
create function public.claim_account(
  p_cedula_hmac text,
  p_last4 text,
  p_name text,
  p_company text,
  p_consent_version text,
  p_requested_role public.claimable_role,
  p_solarverso_id integer default null,
  p_code text default null
) returns public.claim_outcome
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_company text := btrim(coalesce(p_company, ''));
  v_project uuid;
  v_by_code boolean := p_code is not null;
  v_person public.people;
  v_mine public.people;
  v_kind public.claim_kind;
  v_role public.claimable_role := p_requested_role;
  v_held boolean;
begin
  if v_uid is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  -- What the phone built wrong, whatever the database knows.
  if p_cedula_hmac is null or p_cedula_hmac !~ '^[0-9a-f]{64}$' or p_last4 is null or p_last4 !~ '^[0-9]{4}$'
     or char_length(v_name) not between 3 and 120 or char_length(v_company) not between 1 and 80
     or p_requested_role is null or p_consent_version is null then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  if p_code is null and p_solarverso_id is null then
    raise exception 'Falta la obra: el lugar o el código.' using errcode = '22023';
  end if;
  -- An account an operator gave a role to is not one of these.
  if nullif(auth.jwt() -> 'app_metadata' ->> 'role', '') is not null then
    raise exception 'Esta cuenta ya tiene un rol.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account_claims:' || v_uid::text, 0));

  if (select count(*) from public.claim_attempts a where a.user_id = v_uid and a.created_at > now() - interval '24 hours') >= 5 then
    return 'demasiados_codigos';
  end if;

  if v_by_code then
    select j.project_id into v_project
    from public.project_join_codes j join public.projects p on p.id = j.project_id
    where j.code = p_code and p.active;
  else
    select p.id into v_project from public.projects p where p.solarverso_id = p_solarverso_id and p.active;
  end if;
  if v_project is null then
    insert into public.claim_attempts (user_id) values (v_uid);
    return 'obra_desconocida';
  end if;

  if not exists (select 1 from public.account_consent_versions v where v.version = p_consent_version) then
    return 'consentimiento_no_publicado';
  end if;
  if exists (select 1 from public.account_claims c where c.user_id = v_uid and c.status = 'pendiente') then
    return 'solicitud_pendiente';
  end if;
  if (select count(*) from public.account_claims c where c.user_id = v_uid and c.created_at > now() - interval '24 hours') >= 5 then
    return 'demasiadas_solicitudes';
  end if;

  -- What this account is, and what the cédula is: always both asked, so the work is the same.
  select * into v_mine from public.people p where p.user_id = v_uid;
  select * into v_person from public.people p where p.cedula_hmac = p_cedula_hmac;
  v_kind := case
    when v_mine.id is not null and v_mine.id is not distinct from v_person.id then 'traslado'
    when v_person.id is not null and v_person.user_id is not null and v_person.user_id <> v_uid then 'cambio_de_telefono'
    else 'nuevo'
  end;
  if v_kind = 'traslado' then
    -- Her role is hers; she asks only for another project.
    v_role := v_mine.role;
    if exists (select 1 from public.project_assignments a
               where a.user_id = v_uid and a.ended_at is null and a.project_id = v_project) then
      raise exception 'Ya estás en esa obra.' using errcode = '22023';
    end if;
  end if;

  v_held := (select count(*) from public.account_claims c
             where c.project_id = v_project and c.status = 'pendiente' and not c.held_for_office) >= 25;

  insert into public.account_claims (
    user_id, project_id, solarverso_id, requested_role, kind, cedula_hmac, cedula_last4, claimed_name, company,
    person_id, consent_version, held_for_office
  ) values (
    v_uid, v_project, case when v_by_code then null else p_solarverso_id end, v_role, v_kind, p_cedula_hmac, p_last4,
    v_name, v_company, v_person.id, p_consent_version, v_held
  );
  return 'recibido';
end;
$$;

revoke execute on function public.claim_account(text, text, text, text, text, public.claimable_role, integer, text) from public, anon;
grant execute on function public.claim_account(text, text, text, text, text, public.claimable_role, integer, text) to authenticated;

-- «Corregir mis datos»: the pending claim is withdrawn. It counts for the day's five.
create function public.cancel_my_claim() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claim uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('account_claims:' || auth.uid()::text, 0));
  update public.account_claims
  set status = 'rechazada', decided_by = auth.uid(), decided_at = now()
  where user_id = auth.uid() and status = 'pendiente'
  returning id into v_claim;
  if v_claim is not null then
    insert into public.claim_decisions (claim_id, decision, decided_by) values (v_claim, 'rechazada', auth.uid());
  end if;
end;
$$;

revoke execute on function public.cancel_my_claim() from public, anon;
grant execute on function public.cancel_my_claim() to authenticated;

-- ─── What the approver sees ──────────────────────────────────────────────────

-- The pending claims of the projects of the caller: a resident's, the ones that do not wait for the office; the
-- office's, all of them. Never her own. Name, the last four digits and whether the cédula already has a phone —
-- the digest itself never comes out.
create function public.pending_claims(p_limit integer, p_offset integer)
returns table (
  id uuid,
  claimed_name text,
  cedula_last4 text,
  company text,
  project_id uuid,
  project_code text,
  project_name text,
  requested_role public.claimable_role,
  kind public.claim_kind,
  cedula_linked boolean,
  held_for_office boolean,
  can_decide boolean,
  created_at timestamptz
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo quien aprueba personas ve las solicitudes.' using errcode = '42501';
  end if;

  return query
  select
    c.id, c.claimed_name, c.cedula_last4, c.company, c.project_id, p.code, p.name, c.requested_role, c.kind,
    exists (select 1 from public.people x where x.cedula_hmac = c.cedula_hmac and x.user_id is not null),
    c.held_for_office,
    public.claim_decider_ok(c.project_id, c.requested_role, c.held_for_office),
    c.created_at
  from public.account_claims c
  join public.projects p on p.id = c.project_id
  where c.status = 'pendiente'
    and c.user_id <> auth.uid()
    and public.claim_visible_ok(c.project_id, c.held_for_office)
  order by c.created_at, c.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$$;

revoke execute on function public.pending_claims(integer, integer) from public, anon;
grant execute on function public.pending_claims(integer, integer) to authenticated;

-- ─── Deciding ────────────────────────────────────────────────────────────────

-- Approves: the person exists (or her phone moves), the role is hers from this commit on, and she works on the
-- project of the claim. One answer for «not yours» and «no such claim». The approver may change the role asked,
-- within what she may give; a transfer or a phone change keeps the role the person has.
create function public.approve_claim(p_claim_id uuid, p_role public.claimable_role) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_claim public.account_claims;
  v_person public.people;
  v_mine public.people;
  v_role public.claimable_role := p_role;
  v_previous uuid;
  v_name text;
  v_person_id uuid;
begin
  if v_uid is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'No puedes decidir esa solicitud.' using errcode = '42501';
  end if;

  select * into v_claim from public.account_claims c where c.id = p_claim_id for update;
  if not found or v_claim.user_id = v_uid or not public.claim_visible_ok(v_claim.project_id, v_claim.held_for_office) then
    raise exception 'No puedes decidir esa solicitud.' using errcode = '42501';
  end if;
  if v_claim.status <> 'pendiente' then
    raise exception 'Esa solicitud ya se decidió.' using errcode = '22023';
  end if;

  -- What the claim says about the cédula, again, at the moment of deciding.
  perform pg_advisory_xact_lock(hashtextextended('people:' || v_claim.cedula_hmac, 0));
  select * into v_person from public.people p where p.cedula_hmac = v_claim.cedula_hmac;
  select * into v_mine from public.people p where p.user_id = v_claim.user_id;

  if v_person.id is not null and v_person.status = 'retirado' then
    raise exception 'La persona está retirada. Lo resuelve la oficina.' using errcode = '22023';
  end if;
  if v_mine.id is not null and v_mine.id is distinct from v_person.id then
    raise exception 'Esta cuenta ya está ligada a otra persona. Lo resuelve la oficina.' using errcode = '22023';
  end if;
  if v_person.id is not null and v_person.user_id is not null and v_person.user_id <> v_claim.user_id
     and v_claim.kind <> 'cambio_de_telefono' then
    raise exception 'Esa cédula ya tiene cuenta. Lo resuelve la oficina.' using errcode = '22023';
  end if;
  -- A person who has a role keeps it: a transfer or a phone change moves her, it does not promote her.
  if v_person.id is not null and v_person.user_id is not null then
    v_role := v_person.role;
  end if;

  if not public.claim_decider_ok(v_claim.project_id, v_role, v_claim.held_for_office) then
    raise exception 'No puedes dar ese rol.' using errcode = '42501';
  end if;
  -- An account an operator gave a role to is never overwritten (nor given a second one).
  if exists (select 1 from auth.users u
             where u.id = v_claim.user_id and coalesce(u.raw_app_meta_data ->> 'role', '') <> '') then
    raise exception 'Esa cuenta ya tiene un rol.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = v_claim.project_id and p.active) then
    raise exception 'La obra no existe o ya no está activa.' using errcode = '22023';
  end if;
  perform public.check_decider_rate();

  if v_person.id is null then
    insert into public.people (full_name, cedula_hmac, cedula_last4, company, role, user_id, created_by)
    values (v_claim.claimed_name, v_claim.cedula_hmac, v_claim.cedula_last4, v_claim.company, v_role, v_claim.user_id, v_uid)
    returning id into v_person_id;
  else
    v_person_id := v_person.id;
    if v_person.user_id is distinct from v_claim.user_id then
      -- A phone change: the link moves; the old account has no person any more, so no role at once, and the
      -- trigger of `people` ends its assignment.
      v_previous := v_person.user_id;
      update public.people set user_id = v_claim.user_id, role = v_role where id = v_person.id;
    end if;
  end if;
  select p.full_name into v_name from public.people p where p.id = v_person_id;

  -- Her project: the one of the claim, ending the one she had (same lock as `assign_project`).
  perform pg_advisory_xact_lock(hashtextextended('project_assignments:' || v_claim.user_id::text, 0));
  if not exists (select 1 from public.project_assignments a
                 where a.user_id = v_claim.user_id and a.ended_at is null and a.project_id = v_claim.project_id) then
    update public.project_assignments set ended_at = now(), ended_by = v_uid
    where user_id = v_claim.user_id and ended_at is null;
    insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
    values (v_claim.user_id, left(v_name, 120), v_claim.project_id, v_uid);
  end if;

  update public.account_claims
  set status = 'aprobada', decided_by = v_uid, decided_at = now(), decided_role = v_role
  where id = v_claim.id;
  insert into public.claim_decisions (claim_id, decision, decided_by, decided_role, previous_user_id)
  values (v_claim.id, 'aprobada', v_uid, v_role, v_previous);
end;
$$;

revoke execute on function public.approve_claim(uuid, public.claimable_role) from public, anon;
grant execute on function public.approve_claim(uuid, public.claimable_role) to authenticated;

-- «No es de aquí»: whoever sees a claim may reject it (the safe direction). It leaves the account as it was, free
-- to ask again within its daily limit.
create function public.reject_claim(p_claim_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_claim public.account_claims;
begin
  if v_uid is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'No puedes decidir esa solicitud.' using errcode = '42501';
  end if;
  select * into v_claim from public.account_claims c where c.id = p_claim_id for update;
  if not found or v_claim.user_id = v_uid or not public.claim_visible_ok(v_claim.project_id, v_claim.held_for_office) then
    raise exception 'No puedes decidir esa solicitud.' using errcode = '42501';
  end if;
  if v_claim.status <> 'pendiente' then
    raise exception 'Esa solicitud ya se decidió.' using errcode = '22023';
  end if;
  perform public.check_decider_rate();

  update public.account_claims set status = 'rechazada', decided_by = v_uid, decided_at = now() where id = v_claim.id;
  insert into public.claim_decisions (claim_id, decision, decided_by) values (v_claim.id, 'rechazada', v_uid);
end;
$$;

revoke execute on function public.reject_claim(uuid) from public, anon;
grant execute on function public.reject_claim(uuid) to authenticated;

-- ─── The code of the project ─────────────────────────────────────────────────

-- The project the caller works on today, only for a resident or the office with one.
create function public.join_code_for_my_project() returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_code text;
  i integer;
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo un residente o la oficina ve el código de su obra.' using errcode = '42501';
  end if;
  select a.project_id into v_project
  from public.project_assignments a join public.projects p on p.id = a.project_id
  where a.user_id = auth.uid() and a.ended_at is null and p.active;
  if v_project is null then
    raise exception 'No tienes una obra asignada.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('project_join_codes:' || v_project::text, 0));
  select j.code into v_code from public.project_join_codes j where j.project_id = v_project;
  if v_code is not null then
    return v_code;
  end if;
  for i in 1..10 loop
    begin
      v_code := public.new_join_code();
      insert into public.project_join_codes (project_id, code, rotated_by) values (v_project, v_code, auth.uid());
      return v_code;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'No se pudo crear el código. Intenta otra vez.' using errcode = '55000';
end;
$$;

revoke execute on function public.join_code_for_my_project() from public, anon;
grant execute on function public.join_code_for_my_project() to authenticated;

-- A new code: the old one stops working at once.
create function public.rotate_join_code() returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_code text;
  i integer;
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo un residente o la oficina cambia el código de su obra.' using errcode = '42501';
  end if;
  select a.project_id into v_project
  from public.project_assignments a join public.projects p on p.id = a.project_id
  where a.user_id = auth.uid() and a.ended_at is null and p.active;
  if v_project is null then
    raise exception 'No tienes una obra asignada.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('project_join_codes:' || v_project::text, 0));
  for i in 1..10 loop
    begin
      v_code := public.new_join_code();
      insert into public.project_join_codes (project_id, code, rotated_by) values (v_project, v_code, auth.uid())
      on conflict (project_id) do update set code = excluded.code, rotated_at = now(), rotated_by = excluded.rotated_by;
      return v_code;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'No se pudo crear el código. Intenta otra vez.' using errcode = '55000';
end;
$$;

revoke execute on function public.rotate_join_code() from public, anon;
grant execute on function public.rotate_join_code() to authenticated;
