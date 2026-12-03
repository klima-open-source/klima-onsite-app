-- Acceso por cédula y PIN: people, one-time keys and PINs (acceso-por-cedula, «Cambio del 3 de
-- diciembre: cédula y PIN»; tasks S1 and its rework).
--
-- The owner's rule: «la cédula es el usuario y se pone además un PIN» (four digits or more, like a bank card's). A trusted person REGISTERS the worker (the
-- office any of the three field roles for any project; a resident only a storekeeper of her own project) and hands
-- over a ONE-TIME KEY. The worker enters with cédula + key the first time and sets her own PIN; on a new phone
-- or after a reinstall she enters with cédula + PIN. Nobody asks for access and waits: there is no queue.
--
-- The account of a phone stays an anonymous Supabase account with no role, so it can do nothing by itself. Only the
-- server's HMAC of the cédula arrives here (the digits are never in the database). A person is bound to ONE account at
-- a time; signing in on another phone moves the binding and the old phone loses its role at once.
--
-- HOW THE ROLE REACHES THE POLICIES. Nothing here writes `auth.users`: a definer function able to write
-- `raw_app_meta_data` would turn any bug of it into «any user makes herself admin». The role lives in `people.role`
-- (a column of the type `claimable_role`, three values, so no role of the office fits in it), and `jwt_role()` — the
-- one place every policy and function reads the role from — answers «the claim of the token first, else the role of
-- the active person bound to `auth.uid()`». An operator's account is exactly as it was. The functions that read the
-- role of OTHER people from `auth.users` (listings, reminders, the weekly table, assigning) read it through
-- `account_meta(id, raw_app_meta_data)`.
--
-- THE DATABASE IS THE ONLY TRUSTED SWITCH. GoTrue and PostgREST answer to the public key directly, so no flag of the
-- server's routes can be enforced. `access_settings` (one row) holds the kill switch: while `cedula_access_enabled` is
-- false (its default) nobody activates or signs in. The text of the consent must be published too: fail closed.
--
-- CREDENTIALS. Neither a key nor a PIN is ever stored: only `crypt(…, gen_salt('bf', 10))` of `pgcrypto` (it lives
-- in the schema `extensions`, where Supabase installs it). A key is 8 characters of an alphabet with no 0, O, 1 or I,
-- single use, valid 7 days. Failures are counted PER CÉDULA DIGEST — a person known or not, so the counter tells
-- nothing — and 3 in a row lock it for 15 minutes, doubling up to 24 hours: many anonymous accounts cannot brute-force
-- one person. A wrong key, an expired or used one, an unknown cédula and a retired person give the SAME answer, and
-- each runs exactly one `crypt` (a fixed dummy hash when there is nothing to compare), so timing says nothing either.
-- No table of credentials is readable by any API role.
--
-- Three writers that needed no role (location pings, usage events, push subscriptions) now do: with the anonymous
-- sign-up open to the internet, anyone could fill them. A role-less account is refused there by a trigger.
--
-- Run it in its own transaction (`begin; <this file>; commit;`) after 20261202090000, off peak: its foreign keys hold
-- SHARE ROW EXCLUSIVE on `auth.users` and `projects` until the commit. Its first statement sets `lock_timeout` for it.
-- (Run outside a transaction, as the local test does, that statement only warns.)

set local lock_timeout = '3s';

-- `crypt` and `gen_salt`: Supabase installs pgcrypto in the schema `extensions`. Nothing else here may stand in for
-- them, so the migration stops now if they are not there.
create extension if not exists pgcrypto with schema extensions;
do $$
begin
  if to_regprocedure('extensions.crypt(text, text)') is null or to_regprocedure('extensions.gen_salt(text, integer)') is null then
    raise exception 'pgcrypto must be installed in the schema "extensions" (crypt and gen_salt) before this migration.';
  end if;
end $$;

-- ─── Types ───────────────────────────────────────────────────────────────────

-- `registrada`: registered, with a key and no account yet (or after a reset); `activo`: bound to an account, with a
-- PIN; `retirado`: retired by the office or by the resident of her project.
create type public.person_status as enum ('registrada', 'activo', 'retirado');
-- The roles a person can be registered with. The ones of the office are not here, nor can they be added by a
-- function: they are put by the operator, as before.
create type public.claimable_role as enum ('residente', 'sst', 'almacenista');
-- What the phone is told about its own account: nothing yet, working, or replaced (retired, or the person entered
-- on another phone).
create type public.account_status as enum ('sin_reclamar', 'activa', 'desactivada');
create type public.person_event as enum (
  'registrada', 'activada', 'clave_restablecida', 'pin_cambiado', 'entro_en_otro_telefono', 'bloqueada', 'movida',
  'retirada', 'reinstalada', 'borrada', 'cuenta_unida', 'cuenta_desunida', 'datos_corregidos', 'cargo_cambiado',
  'eliminacion_solicitada'
);
-- What the entry functions answer instead of raising, so that a failed attempt is counted and kept.
create type public.access_outcome as enum (
  'ok', 'credenciales_invalidas', 'bloqueada', 'reinicio_necesario', 'dispositivo_cerrado', 'no_disponible',
  'consentimiento_requerido'
);
-- What a person is checked against: her one-time key, or her PIN.
create type public.access_credential as enum ('clave', 'pin');
-- What joining a person with an email account answers besides raising.
create type public.link_outcome as enum ('unida', 'persona_no_encontrada', 'cuenta_desconocida', 'cuenta_ya_unida', 'cuenta_no_permitida');
-- What taking an email account away from a person answers besides raising.
create type public.unlink_outcome as enum ('desunida', 'persona_no_encontrada', 'cuenta_no_unida', 'motivo_requerido');
-- What registering a person answers besides raising.
create type public.register_outcome as enum ('registrada', 'ya_registrada');
-- What the office's bulk import answers for each row, in order. Nothing of the row is answered but its place.
create type public.import_outcome as enum (
  'creada', 'actualizada', 'ya_registrada', 'duplicada_en_el_archivo', 'cedula_invalida', 'rol_invalido', 'datos_invalidos'
);

-- ─── Tables ──────────────────────────────────────────────────────────────────
-- Every foreign key to `auth.users` is `on delete set null`: deleting an account in the Supabase dashboard is never
-- blocked by what these tables remember about it.

-- The kill switch, one row. Written by `set_cedula_access` (admin) and by migrations.
create table public.access_settings (
  id boolean primary key default true check (id),
  -- Closed until an admin opens it: activation and sign-in answer `no_disponible` to everyone.
  cedula_access_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index access_settings_updated_by_idx on public.access_settings (updated_by);
insert into public.access_settings (id) values (true);

-- Every change of the switch, as it was: who, when, from what to what. Nobody rewrites it.
create table public.access_settings_log (
  id uuid primary key default gen_random_uuid(),
  changed_by uuid references auth.users (id) on delete set null,
  changed_by_name text,
  changed_at timestamptz not null default clock_timestamp(),
  before jsonb not null,
  after jsonb not null
);
create index access_settings_log_changed_by_idx on public.access_settings_log (changed_by);

-- A person, registered by someone who knows her. One per cédula digest, one per account.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 3 and 120),
  -- HMAC-SHA256(the server's pepper, digits only). The database never sees the cédula.
  cedula_hmac text not null unique check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  cedula_last4 text not null check (cedula_last4 ~ '^[0-9]{4}$'),
  company text not null check (char_length(company) between 1 and 80),
  -- The role of the account of this person: what `jwt_role()` falls back on. Only the functions below write it.
  role public.claimable_role not null,
  -- Where she works; an assignment of her account to it is made when she activates or enters on a phone. Null for
  -- a person imported before anyone said where: the office gives her a project with `move_person`.
  project_id uuid references public.projects (id),
  -- The account she is bound to now: one at a time.
  user_id uuid unique references auth.users (id) on delete set null,
  status public.person_status not null default 'registrada',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  retired_at timestamptz,
  retired_by uuid references auth.users (id) on delete set null,
  -- Set when the office blanks a person who never activated: her name is gone and her digest replaced.
  erased_at timestamptz,
  -- When she asked, from the app, for her account to be deleted: set once by herself, never by anyone else, and ended by erasing.
  deletion_requested_at timestamptz,
  constraint people_retired_check check ((status = 'retirado') = (retired_at is not null))
);
create index people_created_by_idx on public.people (created_by);
create index people_retired_by_idx on public.people (retired_by);
create index people_project_idx on public.people (project_id);
create index people_status_idx on public.people (status);
create index people_role_idx on public.people (role);
create index people_name_idx on public.people (lower(full_name) text_pattern_ops);

-- The secrets of a person: the hash of her PIN and of her outstanding one-time key. NO grant to any API role.
create table public.person_credentials (
  person_id uuid primary key references public.people (id),
  -- crypt(digest:PIN-digest, gen_salt('bf', 10)); null before she sets one and after a reset.
  pin_hash text,
  pin_set_at timestamptz,
  -- crypt(digest:key-digest, gen_salt('bf', 10)); null once used, replaced or after a retirement.
  key_hash text,
  key_issued_at timestamptz,
  key_expires_at timestamptz,
  -- The consent text she accepted, and when.
  consent_version text,
  consented_at timestamptz,
  constraint person_credentials_key_check check ((key_hash is null) = (key_expires_at is null))
);

-- Failed attempts, counted FIRST per (device account, cédula digest, credential): three in a row lock THAT device on a
-- ladder of 15 minutes doubling up to 24 hours, so a stranger who knows a cédula locks his own device and not the
-- person. Known cédula or not, so the count tells nothing. Nobody reads it.
create table public.access_attempts (
  device uuid not null references auth.users (id) on delete cascade,
  cedula_hmac text not null check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  credential public.access_credential not null,
  failures integer not null default 0,
  -- How many times it has been locked since the last success or reset: the lock lasts 15 minutes × 2^(level-1), up to
  -- a day. The ladder never forgets while a lock is or was recently active: it is forgotten only after a day of quiet
  -- counted from the END of the last lock, a success or a reset.
  lock_level integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (device, cedula_hmac, credential)
);
create index access_attempts_updated_idx on public.access_attempts (updated_at);
create index access_attempts_digest_idx on public.access_attempts (cedula_hmac);

-- The same failures, added up per cédula digest across ALL devices, per credential: ten without a success in between
-- close that credential for good — the PIN until a resident or the office resets the person, the key until a new one is
-- issued. It bounds a targeted guesser to ten PIN tries (thirty key tries) in total, with no time limit: only a success or a reset clears it. Known cédula or not, so it tells nothing;
-- registering a person or resetting her clears it. Nobody reads it.
create table public.access_digest_failures (
  cedula_hmac text not null check (cedula_hmac ~ '^[0-9a-f]{64}$'),
  credential public.access_credential not null,
  failures integer not null default 0,
  hard_locked_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (cedula_hmac, credential)
);
create index access_digest_failures_updated_idx on public.access_digest_failures (updated_at);

-- The failures of one DEVICE account, whatever the cédula and the credential: six within a day put the device on the
-- ladder (15 minutes doubling up to a day), and twenty in all without a success close it for good — it has to be replaced
-- by a new account. It is what bounds a device that tries a new cédula each time (the counters above never reach three).
-- Nobody reads it.
create table public.access_devices (
  device uuid primary key references auth.users (id) on delete cascade,
  window_failures integer not null default 0,
  window_started timestamptz not null default clock_timestamp(),
  total_failures integer not null default 0,
  lock_level integer not null default 0,
  locked_until timestamptz,
  ended_at timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);

-- Every account that was ever bound to a person: the phones she entered on and the email accounts the office joined to
-- her. Her history (her reports, her month, her blockers, her visitors) is read through this, so it follows HER and not
-- the phone. An account serves ONE person in its whole life (the unique key): whoever uses that phone next gets a new
-- account, and sees none of this. Written only by the functions that bind; nobody reads it.
create table public.person_accounts (
  account_id uuid primary key references auth.users (id) on delete cascade,
  person_id uuid not null references public.people (id),
  bound_at timestamptz not null default clock_timestamp(),
  -- How: she entered (the key or the PIN) or the office joined an email account to her.
  source text not null check (source in ('activacion', 'otro_telefono', 'enlace_oficina')),
  bound_by uuid references auth.users (id) on delete set null
);
create index person_accounts_person_idx on public.person_accounts (person_id);
alter table public.person_accounts enable row level security;

-- A canary for the pepper: one row holding the HMAC, under the pepper, of a fixed public string. Whoever uses the pepper first
-- (a route that registers a person, or the owner's loader) writes it; every later use — the routes and the loader — checks
-- it. A server with another pepper than the one that registered the people would make digests that never match anybody:
-- the routes then fail closed with an operational error and the loader stops, and the pepper itself is never shown.
create table public.access_pepper_canary (
  id boolean primary key default true check (id),
  mac text not null check (mac ~ '^[0-9a-f]{64}$'),
  set_at timestamptz not null default now()
);
alter table public.access_pepper_canary enable row level security;
revoke all on public.access_pepper_canary from public, anon, authenticated;

-- What happened to a person, as it happened.
create table public.people_events (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  event public.person_event not null,
  actor uuid references auth.users (id) on delete set null,
  -- Who the actor was called when she did it: the record outlives her account.
  actor_name text check (char_length(actor_name) <= 120),
  -- The account the event ended or started (the one that lost the binding, or the one that got it).
  account_id uuid references auth.users (id) on delete set null,
  -- The project of a registration or a move.
  project_id uuid references public.projects (id),
  -- Why, when someone had to say (taking an email account away from a person who already activated).
  note text check (char_length(note) <= 200),
  -- The real clock, not the transaction's: what happens in one transaction keeps its order.
  created_at timestamptz not null default clock_timestamp()
);
create index people_events_person_idx on public.people_events (person_id);
create index people_events_actor_idx on public.people_events (actor);
create index people_events_account_idx on public.people_events (account_id);
create index people_events_project_idx on public.people_events (project_id);

-- The text the person agrees to when she activates; a row enters in its own migration when legal approves it. The
-- newest one is the one an activation must name.
create table public.account_consent_versions (
  version text primary key check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now()
);
create index person_credentials_consent_idx on public.person_credentials (consent_version);
alter table public.person_credentials
  add constraint person_credentials_consent_fkey foreign key (consent_version) references public.account_consent_versions (version);

-- ─── Privileges and policies ─────────────────────────────────────────────────
-- Nobody writes a table: every write goes through a function. Nobody reads a digest or a hash: the columns that hold
-- one are left out of the grant (the credentials and the attempts are not granted at all).

alter table public.access_settings enable row level security;
alter table public.access_settings_log enable row level security;
alter table public.people enable row level security;
alter table public.person_credentials enable row level security;
alter table public.access_attempts enable row level security;
alter table public.access_digest_failures enable row level security;
alter table public.access_devices enable row level security;
alter table public.people_events enable row level security;
alter table public.account_consent_versions enable row level security;

revoke all on public.access_settings, public.access_settings_log, public.people, public.person_credentials,
  public.access_attempts, public.access_digest_failures, public.access_devices, public.person_accounts, public.people_events, public.account_consent_versions from anon, authenticated;

grant select on public.access_settings, public.access_settings_log, public.people_events, public.account_consent_versions
  to authenticated;
grant select (id, full_name, cedula_last4, company, role, project_id, user_id, status, created_by, created_at, activated_at,
              retired_at, retired_by, erased_at)
  on public.people to authenticated;

create policy access_settings_select on public.access_settings for select to authenticated using (public.is_admin());
create policy access_settings_log_select on public.access_settings_log for select to authenticated using (public.is_admin());
create policy people_select on public.people for select to authenticated using (public.is_admin());
create policy people_events_select on public.people_events for select to authenticated using (public.is_admin());
-- A published text, with no personal data: any account may read which version is current.
create policy account_consent_versions_select on public.account_consent_versions for select to authenticated using (true);

-- (Where the role does not exist, as in a plain Postgres, there is nothing to revoke.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.people_events, public.access_settings_log from service_role;
  end if;
end $$;

-- ─── What is never rewritten ─────────────────────────────────────────────────

create function public.people_events_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Only the deletion of an account may touch a row, and only to null the reference to it.
  if tg_op = 'UPDATE' and (new.actor is null or new.actor = old.actor)
     and (new.account_id is null or new.account_id = old.account_id)
     and (to_jsonb(new) - 'actor' - 'account_id') = (to_jsonb(old) - 'actor' - 'account_id') then
    return new;
  end if;
  -- And erasing a person may replace the name copies on the events she herself generated, nothing else: only inside
  -- `erase_person`, which names the person in a setting that lasts one transaction.
  -- (Her own events, and the events about others where one of her accounts is the actor: she registered, reset or joined them.)
  if tg_op = 'UPDATE' and new.actor_name = 'Persona eliminada'
     and (current_setting('klima.erasing', true) = old.person_id::text
          or old.actor in (select b.account_id from public.person_accounts b where b.person_id = nullif(current_setting('klima.erasing', true), '')::uuid)
          or old.actor = (select p.user_id from public.people p where p.id = nullif(current_setting('klima.erasing', true), '')::uuid))
     and (to_jsonb(new) - 'actor_name') = (to_jsonb(old) - 'actor_name') then
    return new;
  end if;
  raise exception 'Lo que le pasó a una persona solo se agrega: no se cambia ni se borra.';
end;
$$;

revoke execute on function public.people_events_append_only() from public, anon, authenticated;

create trigger people_events_append_only
  before update or delete on public.people_events
  for each row execute function public.people_events_append_only();
create trigger people_events_no_truncate
  before truncate on public.people_events
  for each statement execute function public.people_events_append_only();

create function public.access_settings_log_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.changed_by is null or new.changed_by = old.changed_by)
     and (to_jsonb(new) - 'changed_by') = (to_jsonb(old) - 'changed_by') then
    return new;
  end if;
  raise exception 'El registro de cambios solo se agrega: no se cambia ni se borra.';
end;
$$;

revoke execute on function public.access_settings_log_append_only() from public, anon, authenticated;

create trigger access_settings_log_append_only
  before update or delete on public.access_settings_log
  for each row execute function public.access_settings_log_append_only();
create trigger access_settings_log_no_truncate
  before truncate on public.access_settings_log
  for each statement execute function public.access_settings_log_append_only();

-- A person is retired, never deleted, and her cédula digest never changes — but for the one erasure of a person who
-- never activated, which says so in `erased_at`.
create function public.people_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' or new.id is distinct from old.id
     or (new.cedula_hmac is distinct from old.cedula_hmac and not (new.erased_at is not null and old.erased_at is null)) then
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

-- THE ONE PLACE the role of the caller is read from. The claim of the token first (the operator's:
-- `app_metadata.role`, which only the operator writes), and only when the token has none, the approved role of the
-- account. An empty claim is no claim. Short-circuits: whoever has a token role never touches `people`.
create or replace function public.jwt_role() returns text
language sql stable
set search_path = ''
as $$
  select coalesce(nullif(auth.jwt() -> 'app_metadata' ->> 'role', ''), public.approved_role(), '')
$$;

-- The same question about SOMEONE ELSE, for the definer functions that list people: the role in the metadata the
-- operator wrote, else the approved one of an active person; null when there is none. Only the functions use it.
create function public.account_role(p_user_id uuid) returns text
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(u.raw_app_meta_data ->> 'role', ''),
    (select p.role::text from public.people p where p.user_id = u.id and p.status = 'activo')
  )
  from auth.users u
  where u.id = p_user_id
$$;

revoke execute on function public.account_role(uuid) from public, anon, authenticated;

-- The metadata of someone else's account as the listings must read it: untouched when the operator gave it a role (so
-- everything they read is exactly what they read before); when it has none and an active person is tied to the
-- account, with that person's role and, if the metadata has no name, hers.
create function public.account_meta(p_user_id uuid, p_meta jsonb) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case
       when nullif(p_meta ->> 'role', '') is not null then p_meta
       else coalesce(p_meta, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
              'role', p.role::text,
              'name', case when nullif(btrim(coalesce(p_meta ->> 'name', '')), '') is null then p.full_name end))
     end
     from public.people p where p.user_id = p_user_id and p.status = 'activo'),
    p_meta
  )
$$;

revoke execute on function public.account_meta(uuid, jsonb) from public, anon, authenticated;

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
-- the project's files and its row for two weeks). A token with ANY role in it (known or not) keeps exactly what it
-- had: only an account with no role at all, neither in the token nor approved, loses it.
create or replace function public.can_report_in(p_project_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select (nullif(auth.jwt() -> 'app_metadata' ->> 'role', '') is not null or public.has_app_role()) and exists (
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
-- None of these is for an API role: they are called by the functions below, which run with the owner's rights.
--
-- WHAT REACHES THE DATABASE. A one-time key and a PIN never arrive as typed: the server's route sends
-- `HMAC-SHA256(pepper, secret)` in hex (64 characters) and the database bcrypts THAT. A copy of the database alone
-- cannot be brute-forced (it takes the pepper), and a caller who goes around the server cannot even try a PIN: he cannot
-- compute a valid input. So the rules of what a PIN may be (4 to 8 digits, nothing easy) are the route's, in a module
-- the phone shares; what the database can still see — that the input is a 64-character digest — it checks.

-- The hash every check compares against when there is nothing real to compare (an unknown cédula, a retired person, a
-- key already used): `crypt` runs once, at the same cost, whatever the answer, so timing says nothing about who exists.
-- Only after the cheap gates (the switch, the lock of the device, the hard lock of the person) have said yes.
create function public.access_dummy_hash() returns text
language sql immutable
set search_path = ''
as $$
  select '$2a$10$oR00WQbfzvU43I3xr2vt2O9ITu6NErOW2H.JfyxyaLHvtrK5tqZhS'::text
$$;

revoke execute on function public.access_dummy_hash() from public, anon, authenticated;

create function public.access_enabled() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select coalesce((select s.cedula_access_enabled from public.access_settings s), false)
$$;

revoke execute on function public.access_enabled() from public, anon, authenticated;

-- The consent text an activation must name: the newest published; null while none is (everything answers «no disponible»).
create function public.current_consent() returns text
language sql stable
security definer
set search_path = ''
as $$
  select v.version from public.account_consent_versions v order by v.published_at desc, v.version desc limit 1
$$;

revoke execute on function public.current_consent() from public, anon, authenticated;

-- Whether an input is what the server sends: a hex digest of 64 characters.
create function public.access_mac_ok(p_mac text) returns boolean
language sql immutable
set search_path = ''
as $$
  select p_mac is not null and p_mac ~ '^[0-9a-f]{64}$'
$$;

revoke execute on function public.access_mac_ok(text) from public, anon, authenticated;

-- Whether the session is a device account: an anonymous one. The way in is for those and no other (an account with an email
-- that was given no role would pass every other check).
create function public.access_is_device() returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

revoke execute on function public.access_is_device() from public, anon, authenticated;

-- Whether this account already served a person other than the one of this digest, now or ever (called with the digest's
-- lock held). Such an account is closed for new entries: it says nothing about the digest, so it is told before any work.
create function public.access_account_is_taken(p_account uuid, p_digest text) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.people x where x.user_id = p_account and x.cedula_hmac <> p_digest)
      or exists (select 1 from public.person_accounts b join public.people x on x.id = b.person_id
                 where b.account_id = p_account and x.cedula_hmac <> p_digest)
$$;

revoke execute on function public.access_account_is_taken(uuid, text) from public, anon, authenticated;

-- Remembers that this account was bound to this person (the same person again is nothing new).
create function public.access_remember_binding(p_person uuid, p_account uuid, p_source text, p_by uuid) returns boolean
language sql
security definer
set search_path = ''
as $$
  with inserted as (
    insert into public.person_accounts (person_id, account_id, source, bound_by)
    values (p_person, p_account, p_source, p_by)
    on conflict (account_id) do nothing
    returning 1
  )
  select exists (select 1 from inserted)
$$;

revoke execute on function public.access_remember_binding(uuid, uuid, text, uuid) from public, anon, authenticated;

-- Whether an email account joined to a person STILL is what it was when it was joined: email confirmed, not an anonymous
-- account, and holding the person's own field role. Checked every time the join matters (reads, inheriting projects): the
-- role of an account can change after it was joined (promoted to administrator, handed to someone else).
create function public.access_linked_valid(p_account uuid, p_role public.claimable_role) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_account
      and u.email_confirmed_at is not null
      and coalesce(u.raw_app_meta_data ->> 'provider', '') <> 'anonymous'
      and u.raw_app_meta_data ->> 'role' = p_role::text)
$$;

revoke execute on function public.access_linked_valid(uuid, public.claimable_role) from public, anon, authenticated;

-- Every account of the person this account belongs to (itself included): what «mine» means for anything the person did
-- from any of her phones. Internal: the listings that need it ask it.
create function public.accounts_of(p_account uuid) returns setof uuid
language sql stable
security definer
set search_path = ''
as $$
  select p_account
  union
  select b2.account_id from public.person_accounts b
  join public.person_accounts b2 on b2.person_id = b.person_id
  join public.people pe on pe.id = b2.person_id
  where b.account_id = p_account
    and (b2.source <> 'enlace_oficina' or public.access_linked_valid(b2.account_id, pe.role))
$$;

revoke execute on function public.accounts_of(uuid) from public, anon, authenticated;

-- The accounts whose history is the caller's. A person who is active, from the account she holds now: every account ever
-- bound to her. Any phone account that is not that — replaced, reset, stolen, or of a retired person — none. An account
-- that never was a person's (email accounts nobody joined) only itself, as always.
create function public.my_accounts() returns setof uuid
language sql stable
security definer
set search_path = ''
as $$
  -- The person whose binding this account is NOW, while she is active: every account that was ever hers.
  select b.account_id from public.person_accounts b
  join public.people pe on pe.id = b.person_id
  where auth.uid() is not null
    and pe.id = (select p.id from public.people p where p.user_id = auth.uid() and p.status = 'activo')
    and (b.source <> 'enlace_oficina' or public.access_linked_valid(b.account_id, pe.role))
  union
  -- An account that never belonged to any person (an email account nobody joined) reads its own, as always; so does an
  -- email account the office joined (it keeps working as it did). A phone account that is no longer the binding of an
  -- active person — replaced, reset, stolen, every one of a retired person — reads NOTHING.
  select auth.uid()
  where auth.uid() is not null
    and (not exists (select 1 from public.person_accounts b where b.account_id = auth.uid())
         or exists (select 1 from public.person_accounts b where b.account_id = auth.uid() and b.source = 'enlace_oficina'))
$$;

revoke execute on function public.my_accounts() from public, anon;
grant execute on function public.my_accounts() to authenticated;

-- Whether the way in is on, for the route that makes a device account BEFORE there is a session: a yes or a no and nothing
-- else (the phone is told as much when it tries). Open to anyone because it has to be.
create function public.cedula_access_open() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select coalesce((select s.cedula_access_enabled from public.access_settings s limit 1), false)
$$;

revoke execute on function public.cedula_access_open() from public;
grant execute on function public.cedula_access_open() to anon, authenticated;

-- Checks the canary: `ok` when it agrees (or when it was just written), `mismatch` when the pepper is not the one the people
-- were registered with, `sin_canario` when there is none yet and the caller may not write it. Only an administrator or the
-- database's owner write the first one. Nothing but one of those words leaves.
create function public.access_check_pepper(p_mac text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mac text;
begin
  if not public.access_mac_ok(p_mac) then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  select c.mac into v_mac from public.access_pepper_canary c;
  if not found then
    -- Only an administrator or the database's owner (no session) write the first one: never a resident or a phone account,
    -- who would only be able to set a wrong value. They are told there is none yet, and nothing is written.
    if not (auth.uid() is null or public.is_admin()) then
      return 'sin_canario';
    end if;
    insert into public.access_pepper_canary (mac) values (p_mac) on conflict (id) do nothing;
    select c.mac into v_mac from public.access_pepper_canary c;
  end if;
  return case when v_mac = p_mac then 'ok' else 'mismatch' end;
end;
$$;

revoke execute on function public.access_check_pepper(text) from public, anon;
grant execute on function public.access_check_pepper(text) to authenticated;

-- Takes the lock of a person's access: the SAME advisory lock, in the same order, as every entry (`access_verify`).
-- Every function that changes a person — retire, reinstate, reset, move, erase, register — calls this first and uses the
-- row it gives back, read AFTER the lock: an entry that started before the change has finished, or will find the person
-- as the change left her. Null when there is no such person.
create function public.access_lock_person(p_person_id uuid) returns public.people
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digest text;
  v_person public.people;
begin
  select p.cedula_hmac into v_digest from public.people p where p.id = p_person_id;
  if v_digest is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('access:' || v_digest, 0));
  select * into v_person from public.people p where p.id = p_person_id for update;
  return v_person;
end;
$$;

revoke execute on function public.access_lock_person(uuid) from public, anon, authenticated;

-- Counts a failed attempt: against the DEVICE in all (six within a day put it on the ladder, twenty without a success
-- close it for good), against the device and this cédula and credential (three in a row lock that pair on a ladder of
-- 15 minutes doubling up to 24 hours), and against the cédula across all devices (ten PIN failures, or thirty of the key,
-- without a success in between close that credential until a reset; a closed key is gone). A lock of a pair and a
-- hard lock of a known person leave an event her approvers can read. The counters of a known person are NEVER forgotten
-- by time — only a success of hers or a reset clears them; those of a cédula nobody registered are forgotten after a
-- month (registering her clears them anyway). The ladders of a pair are forgotten only after a day of quiet counted from
-- the END of their last lock, a few at a time — so the top step of 24 hours does not reset itself.
create function public.access_record_failure(p_device uuid, p_digest text, p_credential public.access_credential) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_pair_threshold constant integer := 3;
  c_device_window_threshold constant integer := 6;
  c_device_total constant integer := 20;
  c_first_lock constant interval := interval '15 minutes';
  c_longest_lock constant interval := interval '24 hours';
  v_threshold integer := case p_credential when 'pin' then 10 else 30 end;
  v_pair public.access_attempts;
  v_total public.access_digest_failures;
  v_device public.access_devices;
begin
  delete from public.access_attempts a
  where (a.device, a.cedula_hmac, a.credential) in (
    select x.device, x.cedula_hmac, x.credential from public.access_attempts x
    where greatest(x.updated_at, coalesce(x.locked_until, x.updated_at)) < now() - interval '1 day' limit 100);
  delete from public.access_digest_failures d
  where (d.cedula_hmac, d.credential) in (
    select x.cedula_hmac, x.credential from public.access_digest_failures x
    where x.updated_at < now() - interval '30 days'
      and not exists (select 1 from public.people p where p.cedula_hmac = x.cedula_hmac) limit 100);

  -- The device, in all.
  insert into public.access_devices (device, window_failures, total_failures) values (p_device, 1, 1)
  on conflict (device) do update
    set window_failures = case when public.access_devices.window_started < now() - interval '24 hours' then 1
                               else public.access_devices.window_failures + 1 end,
        window_started = case when public.access_devices.window_started < now() - interval '24 hours' then clock_timestamp()
                              else public.access_devices.window_started end,
        total_failures = public.access_devices.total_failures + 1,
        updated_at = clock_timestamp()
  returning * into v_device;
  if v_device.total_failures >= c_device_total and v_device.ended_at is null then
    update public.access_devices set ended_at = clock_timestamp() where device = p_device;
  elsif v_device.window_failures >= c_device_window_threshold then
    update public.access_devices
    set window_failures = 0, window_started = clock_timestamp(), lock_level = v_device.lock_level + 1,
        locked_until = now() + least(c_first_lock * power(2, least(v_device.lock_level, 10)), c_longest_lock)
    where device = p_device;
  end if;

  -- The device and this cédula and credential.
  insert into public.access_attempts (device, cedula_hmac, credential, failures) values (p_device, p_digest, p_credential, 1)
  on conflict (device, cedula_hmac, credential)
    do update set failures = public.access_attempts.failures + 1, updated_at = clock_timestamp()
  returning * into v_pair;
  if v_pair.failures >= c_pair_threshold then
    update public.access_attempts
    set failures = 0, lock_level = v_pair.lock_level + 1, updated_at = clock_timestamp(),
        locked_until = now() + least(c_first_lock * power(2, least(v_pair.lock_level, 10)), c_longest_lock)
    where device = p_device and cedula_hmac = p_digest and credential = p_credential;
    insert into public.people_events (person_id, event)
    select p.id, 'bloqueada' from public.people p where p.cedula_hmac = p_digest;
  end if;

  -- The cédula, across all devices.
  insert into public.access_digest_failures (cedula_hmac, credential, failures) values (p_digest, p_credential, 1)
  on conflict (cedula_hmac, credential)
    do update set failures = public.access_digest_failures.failures + 1, updated_at = clock_timestamp()
  returning * into v_total;
  if v_total.failures >= v_threshold and v_total.hard_locked_at is null then
    update public.access_digest_failures set hard_locked_at = clock_timestamp()
    where cedula_hmac = p_digest and credential = p_credential;
    if p_credential = 'clave' then
      update public.person_credentials set key_hash = null, key_expires_at = null
      where person_id in (select p.id from public.people p where p.cedula_hmac = p_digest);
    end if;
    insert into public.people_events (person_id, event)
    select p.id, 'bloqueada' from public.people p where p.cedula_hmac = p_digest;
  end if;
end;
$$;

revoke execute on function public.access_record_failure(uuid, text, public.access_credential) from public, anon, authenticated;

-- THE ONE CHECK of a credential, for every entry point, called with the session of a device account. The cheap gates come
-- first and cost no `crypt`, no lock and no write: a closed device answers `dispositivo_cerrado`, a locked one `bloqueada`
-- with the seconds left. Then the lock of the digest (the one every change of a person takes), then the cheap gates of the
-- pair and of the person (`reinicio_necesario` for a closed credential). Then `crypt` runs ONCE against the person's
-- hash — the key (status `registrada`, not used, not expired) or the PIN (status `activo`), over the digest and the
-- server's digest of the secret — or against the dummy hash when there is none; a wrong answer is counted and always the
-- same `credenciales_invalidas`; a right one clears the counters of that credential. It answers a value and never raises,
-- so the count it just made is kept.
create function public.access_verify(p_digest text, p_credential public.access_credential, p_secret_mac text)
returns table (outcome public.access_outcome, retry integer, person uuid)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_device uuid := auth.uid();
  v_gate public.access_devices;
  v_row public.access_attempts;
  v_person public.people;
  v_credentials public.person_credentials;
  v_hash text;
  v_ok boolean;
begin
  if v_device is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  if not public.access_mac_ok(p_digest) then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;

  select * into v_gate from public.access_devices d where d.device = v_device;
  if found and v_gate.ended_at is not null then
    return query select 'dispositivo_cerrado'::public.access_outcome, null::integer, null::uuid;
    return;
  end if;
  if found and v_gate.locked_until is not null and v_gate.locked_until > now() then
    return query select 'bloqueada'::public.access_outcome, ceil(extract(epoch from v_gate.locked_until - now()))::integer, null::uuid;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('access:' || p_digest, 0));

  select * into v_row from public.access_attempts a
  where a.device = v_device and a.cedula_hmac = p_digest and a.credential = p_credential;
  if found and v_row.locked_until is not null and v_row.locked_until > now() then
    return query select 'bloqueada'::public.access_outcome, ceil(extract(epoch from v_row.locked_until - now()))::integer, null::uuid;
    return;
  end if;
  if exists (select 1 from public.access_digest_failures d
             where d.cedula_hmac = p_digest and d.credential = p_credential and d.hard_locked_at is not null) then
    return query select 'reinicio_necesario'::public.access_outcome, null::integer, null::uuid;
    return;
  end if;

  select * into v_person from public.people p where p.cedula_hmac = p_digest;
  if found then
    select * into v_credentials from public.person_credentials c where c.person_id = v_person.id;
  end if;
  v_hash := case
    when v_person.id is null then null
    when p_credential = 'clave' then
      case when v_person.status = 'registrada' and v_credentials.key_hash is not null and v_credentials.key_expires_at > now()
           then v_credentials.key_hash end
    else
      case when v_person.status = 'activo' then v_credentials.pin_hash end
  end;
  v_ok := v_hash is not null
          and extensions.crypt(p_digest || ':' || coalesce(p_secret_mac, ''), v_hash) = v_hash;
  if v_hash is null then
    -- The same work for nothing: the answer is already known, the time must not say so.
    perform extensions.crypt(p_digest || ':' || coalesce(p_secret_mac, ''), public.access_dummy_hash());
  end if;

  if v_ok then
    -- Nothing is forgotten here: the caller forgets when the entry is completed (`access_clear_counters`).
    return query select 'ok'::public.access_outcome, null::integer, v_person.id;
  else
    perform public.access_record_failure(v_device, p_digest, p_credential);
    return query select 'credenciales_invalidas'::public.access_outcome, null::integer, null::uuid;
  end if;
end;
$$;

revoke execute on function public.access_verify(text, public.access_credential, text) from public, anon, authenticated;

-- What a COMPLETED entry forgets: the ladder of this device and this cédula, the count of the cédula for that credential
-- and the device's own count. A right credential that ends in «consent required» binds nothing and so forgets nothing.
create function public.access_clear_counters(p_device uuid, p_digest text, p_credential public.access_credential) returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.access_attempts a where a.device = p_device and a.cedula_hmac = p_digest and a.credential = p_credential;
  delete from public.access_digest_failures d where d.cedula_hmac = p_digest and d.credential = p_credential;
  delete from public.access_devices d where d.device = p_device
$$;

revoke execute on function public.access_clear_counters(uuid, text, public.access_credential) from public, anon, authenticated;

-- Binds an account to a person: her assignment to her project, on this account. Reads the person again, under the lock
-- the caller holds, and refuses anyone who is not active and bound to exactly this account: a call that began before a
-- retirement can never put an assignment on a retired person.
-- Where an assignment came from, when it was not the office's own choice of a project (see `access_assign`).
alter table public.project_assignments add column origin text check (char_length(origin) <= 200);

create function public.access_assign(p_person_id uuid, p_user uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
begin
  select * into v_person from public.people p where p.id = p_person_id;
  if not found or v_person.status <> 'activo' or v_person.user_id is distinct from p_user then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project_assignments:' || p_user::text, 0));
  -- A person with no project of her own takes, if the office joined an email account to her, the projects that account
  -- works on — only when this account has none. With neither, she has no place until the office gives her one.
  if v_person.project_id is null then
    insert into public.project_assignments (user_id, user_name, project_id, assigned_by, origin)
    select p_user, left(v_person.full_name, 120), a.project_id, coalesce(b.bound_by, v_person.created_by),
           'heredada de la cuenta de correo unida por la oficina'
    from public.project_assignments a
    join public.person_accounts b on b.account_id = a.user_id and b.person_id = v_person.id and b.source = 'enlace_oficina'
      and public.access_linked_valid(b.account_id, v_person.role)
    join public.projects pr on pr.id = a.project_id and pr.active and not pr.is_test
    where a.ended_at is null and a.user_id <> p_user
      and not exists (select 1 from public.project_assignments mine where mine.user_id = p_user and mine.ended_at is null);
    return;
  end if;
  if not exists (select 1 from public.project_assignments a
                 where a.user_id = p_user and a.ended_at is null and a.project_id = v_person.project_id) then
    update public.project_assignments set ended_at = now(), ended_by = auth.uid() where user_id = p_user and ended_at is null;
    insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
    values (p_user, left(v_person.full_name, 120), v_person.project_id, v_person.created_by);
  end if;
end;
$$;

revoke execute on function public.access_assign(uuid, uuid) from public, anon, authenticated;

-- ─── Entering ────────────────────────────────────────────────────────────────

-- The first entry of a registered person: her cédula, the one-time key and a PIN of her own (both as the server's
-- digests), from the session of the device account that is going to be hers. A wrong key, an expired or used one, a retired
-- person and an unknown cédula answer the same, and are counted against the device and against the cédula. It needs the
-- CURRENT consent text, recorded with its time. Binds this account to her, activates her and puts the account on her
-- project: the role applies from now on. Everything about her is read AGAIN after the lock, so a key superseded by a
-- reset, or a retirement that committed first, can never activate her.
create function public.activate_account(p_cedula_hmac text, p_key_mac text, p_pin_mac text, p_consent_version text)
returns table (outcome public.access_outcome, retry_after_seconds integer, required_consent text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_current text := public.current_consent();
  v_check record;
  v_person public.people;
begin
  if v_uid is null or not public.access_is_device() then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  -- An account an operator gave a role to is not one of these.
  if nullif(auth.jwt() -> 'app_metadata' ->> 'role', '') is not null then
    raise exception 'Esta cuenta ya tiene un rol.' using errcode = '42501';
  end if;
  if not public.access_mac_ok(p_cedula_hmac) or not public.access_mac_ok(p_key_mac) or not public.access_mac_ok(p_pin_mac) then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  if not public.access_enabled() or v_current is null then
    return query select 'no_disponible'::public.access_outcome, null::integer, null::text;
    return;
  end if;

  -- An account that already served someone else is closed for this: before any work and with nothing counted, so it
  -- says nothing about the key or the cédula. The phone drops it and asks for a new one.
  perform pg_advisory_xact_lock(hashtextextended('access:' || p_cedula_hmac, 0));
  if public.access_account_is_taken(v_uid, p_cedula_hmac) then
    return query select 'dispositivo_cerrado'::public.access_outcome, null::integer, null::text;
    return;
  end if;

  select * into v_check from public.access_verify(p_cedula_hmac, 'clave', p_key_mac);
  if v_check.outcome <> 'ok' then
    return query select v_check.outcome, v_check.retry, null::text;
    return;
  end if;
  if p_consent_version is distinct from v_current then
    return query select 'consentimiento_requerido'::public.access_outcome, null::integer, v_current;
    return;
  end if;
  select * into v_person from public.people p where p.id = v_check.person for update;
  if v_person.status <> 'registrada' then
    return query select 'credenciales_invalidas'::public.access_outcome, null::integer, null::text;
    return;
  end if;
  update public.person_credentials
  set pin_hash = extensions.crypt(p_cedula_hmac || ':' || p_pin_mac, extensions.gen_salt('bf', 10)), pin_set_at = now(),
      key_hash = null, key_expires_at = null, consent_version = v_current, consented_at = now()
  where person_id = v_person.id;
  update public.people set user_id = v_uid, status = 'activo', activated_at = now() where id = v_person.id;
  perform public.access_remember_binding(v_person.id, v_uid, 'activacion', v_uid);
  -- Whoever tried her PIN while she had none cannot have a head start on it.
  delete from public.access_digest_failures d where d.cedula_hmac = p_cedula_hmac and d.credential = 'pin';
  delete from public.access_attempts a where a.cedula_hmac = p_cedula_hmac and a.credential = 'pin';
  perform public.access_assign(v_person.id, v_uid);
  perform public.access_clear_counters(v_uid, p_cedula_hmac, 'clave');
  insert into public.people_events (person_id, event, actor, actor_name, account_id, project_id)
  values (v_person.id, 'activada', v_uid, null, v_uid, v_person.project_id);
  return query select 'ok'::public.access_outcome, null::integer, null::text;
end;
$$;

revoke execute on function public.activate_account(text, text, text, text) from public, anon;
grant execute on function public.activate_account(text, text, text, text) to authenticated;

-- A person who has a PIN enters on a new phone (or after a reinstall): cédula and PIN, from the session of the new
-- device account. The same gates, counting and answers as the key; a retired person, or one with no PIN, answers like
-- a wrong one. The binding MOVES to this account: the old phone loses its role at once, its assignment ends in the same
-- statement and its `my_account_status()` says it was replaced. When the consent text changed since she accepted, nothing
-- moves until the new version is named.
create function public.sign_in_with_cedula(p_cedula_hmac text, p_pin_mac text, p_consent_version text default null)
returns table (outcome public.access_outcome, retry_after_seconds integer, required_consent text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_current text := public.current_consent();
  v_check record;
  v_person public.people;
  v_accepted text;
  v_previous uuid;
begin
  if v_uid is null or not public.access_is_device() then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  if nullif(auth.jwt() -> 'app_metadata' ->> 'role', '') is not null then
    raise exception 'Esta cuenta ya tiene un rol.' using errcode = '42501';
  end if;
  if not public.access_mac_ok(p_cedula_hmac) or not public.access_mac_ok(p_pin_mac) then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  if not public.access_enabled() or v_current is null then
    return query select 'no_disponible'::public.access_outcome, null::integer, null::text;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('access:' || p_cedula_hmac, 0));
  if public.access_account_is_taken(v_uid, p_cedula_hmac) then
    return query select 'dispositivo_cerrado'::public.access_outcome, null::integer, null::text;
    return;
  end if;

  select * into v_check from public.access_verify(p_cedula_hmac, 'pin', p_pin_mac);
  if v_check.outcome <> 'ok' then
    return query select v_check.outcome, v_check.retry, null::text;
    return;
  end if;
  select c.consent_version into v_accepted from public.person_credentials c where c.person_id = v_check.person;
  if v_accepted is distinct from v_current and p_consent_version is distinct from v_current then
    return query select 'consentimiento_requerido'::public.access_outcome, null::integer, v_current;
    return;
  end if;
  select * into v_person from public.people p where p.id = v_check.person for update;
  if v_person.status <> 'activo' then
    return query select 'credenciales_invalidas'::public.access_outcome, null::integer, null::text;
    return;
  end if;
  if v_accepted is distinct from v_current then
    update public.person_credentials set consent_version = v_current, consented_at = now() where person_id = v_person.id;
  end if;
  if v_person.user_id is distinct from v_uid then
    v_previous := v_person.user_id;
    update public.people set user_id = v_uid where id = v_person.id;
    perform public.access_remember_binding(v_person.id, v_uid, 'otro_telefono', v_uid);
    perform public.access_assign(v_person.id, v_uid);
    insert into public.people_events (person_id, event, actor, actor_name, account_id, project_id)
    values (v_person.id, 'entro_en_otro_telefono', v_uid, null, v_previous, v_person.project_id);
  end if;
  perform public.access_clear_counters(v_uid, p_cedula_hmac, 'pin');
  return query select 'ok'::public.access_outcome, null::integer, null::text;
end;
$$;

revoke execute on function public.sign_in_with_cedula(text, text, text) from public, anon;
grant execute on function public.sign_in_with_cedula(text, text, text) to authenticated;

-- The bound account changes its PIN: the current one is checked as at the door (same gates, same counting, same lock),
-- and the person is read again after it, so a reset or a retirement that committed first leaves nothing written.
create function public.change_pin(p_current_mac text, p_new_mac text)
returns table (outcome public.access_outcome, retry_after_seconds integer, required_consent text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_digest text;
  v_check record;
  v_person public.people;
begin
  if v_uid is null or not public.access_is_device() then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  select p.cedula_hmac into v_digest from public.people p where p.user_id = v_uid and p.status = 'activo';
  if v_digest is null then
    raise exception 'Esta cuenta no tiene un PIN que cambiar.' using errcode = '42501';
  end if;
  if not public.access_mac_ok(p_current_mac) or not public.access_mac_ok(p_new_mac) then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  if not public.access_enabled() then
    return query select 'no_disponible'::public.access_outcome, null::integer, null::text;
    return;
  end if;
  select * into v_check from public.access_verify(v_digest, 'pin', p_current_mac);
  if v_check.outcome <> 'ok' then
    return query select v_check.outcome, v_check.retry, null::text;
    return;
  end if;
  select * into v_person from public.people p where p.id = v_check.person for update;
  if v_person.status <> 'activo' or v_person.user_id is distinct from v_uid then
    return query select 'credenciales_invalidas'::public.access_outcome, null::integer, null::text;
    return;
  end if;
  update public.person_credentials
  set pin_hash = extensions.crypt(v_person.cedula_hmac || ':' || p_new_mac, extensions.gen_salt('bf', 10)), pin_set_at = now()
  where person_id = v_person.id;
  insert into public.people_events (person_id, event, actor, actor_name, account_id)
  values (v_person.id, 'pin_cambiado', v_uid, null, v_uid);
  perform public.access_clear_counters(v_uid, v_person.cedula_hmac, 'pin');
  return query select 'ok'::public.access_outcome, null::integer, null::text;
end;
$$;

revoke execute on function public.change_pin(text, text) from public, anon;
grant execute on function public.change_pin(text, text) to authenticated;

-- ─── The account's own functions ─────────────────────────────────────────────

-- Where the account stands: `activa` when it has a role of the app (a token's or its person's); `desactivada` when it
-- is tied to a person who was retired, or was the account of one who entered on another phone or whose access was
-- reset; `sin_reclamar` otherwise. This is also how a phone learns it was replaced: it asks.
create function public.my_account_status() returns public.account_status
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  if public.has_app_role() then
    return 'activa';
  end if;
  if exists (select 1 from public.people p where p.user_id = v_uid)
     or exists (select 1 from public.people_events e
                where e.account_id = v_uid and e.event in ('entro_en_otro_telefono', 'clave_restablecida', 'retirada', 'movida')) then
    return 'desactivada';
  end if;
  return 'sin_reclamar';
end;
$$;

revoke execute on function public.my_account_status() from public, anon;
grant execute on function public.my_account_status() to authenticated;

-- Why this account no longer holds a person, as far as the record says: she entered on another phone, the office
-- restored her access, or she was retired. Null when it holds one, or none was ever bound to it. The phone says so to
-- whoever opens it, so it is a word, not a name: nothing of any other account or person leaves here.
create function public.my_account_end() returns text
language sql stable
security definer
set search_path = ''
as $$
  select case e.event
    when 'entro_en_otro_telefono' then 'other_phone'
    when 'clave_restablecida' then 'access_restored'
    else 'no_longer_active'
  end
  from public.people_events e
  where e.account_id = auth.uid() and e.event in ('entro_en_otro_telefono', 'clave_restablecida', 'retirada')
  order by e.created_at desc
  limit 1
$$;

revoke execute on function public.my_account_end() from public, anon;
grant execute on function public.my_account_end() to authenticated;

-- Who this account is, for the phone to key what is hers by the PERSON and not by the account (a person who enters on a
-- new phone is a new account, and her reports and her month follow her): her id and her own name. Null for an account
-- bound to nobody.
create function public.my_person() returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'name', p.full_name)
  from public.people p
  where p.user_id = auth.uid() and p.status = 'activo'
$$;

revoke execute on function public.my_person() from public, anon;
grant execute on function public.my_person() to authenticated;

-- ─── Registering ─────────────────────────────────────────────────────────────

-- Who the caller may register or reset: the office anyone; a resident only a storekeeper of the project she works on
-- today (that project exactly, not the terrain). The one message for every refusal.
create function public.access_may_manage(p_role public.claimable_role, p_project_id uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select case public.jwt_role()
    when 'admin' then true
    when 'residente' then p_role = 'almacenista' and exists (
      select 1 from public.project_assignments mine
      where mine.user_id = auth.uid() and mine.ended_at is null and mine.project_id = p_project_id)
    else false
  end
$$;

revoke execute on function public.access_may_manage(public.claimable_role, uuid) from public, anon, authenticated;

-- A cap on how many keys one actor can ask for in a day, registering or resetting, and on how many cédulas she can
-- try: without it a resident could use «ya está registrada» to ask the company which cédulas it knows. Nobody reads it.
create table public.access_issues (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null references auth.users (id) on delete cascade,
  issued_at timestamptz not null default now()
);
create index access_issues_actor_idx on public.access_issues (actor, issued_at desc);
alter table public.access_issues enable row level security;
revoke all on public.access_issues from anon, authenticated;

create function public.access_count_issue() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_per_day constant integer := 100;
begin
  perform pg_advisory_xact_lock(hashtextextended('access_issues:' || auth.uid()::text, 0));
  delete from public.access_issues i where i.id in (select x.id from public.access_issues x where x.issued_at < now() - interval '2 days' limit 100);
  if (select count(*) from public.access_issues i where i.actor = auth.uid() and i.issued_at > now() - interval '1 day') >= c_per_day then
    raise exception 'Pediste muchas claves hoy. Intenta mañana.' using errcode = '54000';
  end if;
  insert into public.access_issues (actor) values (auth.uid());
end;
$$;

revoke execute on function public.access_count_issue() from public, anon, authenticated;

-- How many keys the caller handed out in the last day, and the cap: the screen warns when it is near.
create function public.keys_given_today() returns table (used integer, cap integer)
language sql stable
security definer
set search_path = ''
as $$
  select (select count(*)::integer from public.access_issues i where i.actor = auth.uid() and i.issued_at > now() - interval '1 day'), 100
  where auth.uid() is not null and public.jwt_role() in ('admin', 'residente')
$$;

revoke execute on function public.keys_given_today() from public, anon;
grant execute on function public.keys_given_today() to authenticated;

-- Registers a person for a project with the digest of her ONE-TIME KEY (8 characters the server made, shown once to the
-- one who registers her and never seen here), kept only as a salted bcrypt hash of that digest, valid 7 days, single use. A cédula that is already a person is NOT registered again: it answers
-- `ya_registrada`, with the project and status only for the office (a resident sees them only when it is her own
-- project). The audit event keeps who registered her, by the name she had.
create function public.register_person(
  p_project_id uuid,
  p_cedula_hmac text,
  p_last4 text,
  p_name text,
  p_company text,
  p_role public.claimable_role,
  p_key_mac text
) returns table (
  outcome public.register_outcome,
  person_id uuid,
  existing_project_code text,
  existing_project_name text,
  existing_status public.person_status,
  -- The project she was registered at, when she was.
  project_code text,
  project_name text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c_key_days constant integer := 7;
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_company text := btrim(coalesce(p_company, ''));
  v_existing public.people;
  v_own_project boolean;
  v_id uuid;
begin
  if v_uid is null or p_role is null or p_project_id is null or not public.access_may_manage(p_role, p_project_id) then
    raise exception 'No puedes registrar a esa persona.' using errcode = '42501';
  end if;
  if p_cedula_hmac is null or p_cedula_hmac !~ '^[0-9a-f]{64}$' or p_last4 is null or p_last4 !~ '^[0-9]{4}$'
     or not public.access_mac_ok(p_key_mac)
     or char_length(v_name) not between 3 and 120 or char_length(v_company) not between 1 and 80 then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.active) then
    raise exception 'La obra no existe o ya no está activa.' using errcode = '22023';
  end if;
  -- The lock of her access first, the count of keys second: the same order as `reset_access`.
  perform pg_advisory_xact_lock(hashtextextended('access:' || p_cedula_hmac, 0));
  perform public.access_count_issue();

  select * into v_existing from public.people x where x.cedula_hmac = p_cedula_hmac;
  if found then
    v_own_project := public.jwt_role() = 'admin' or v_existing.project_id = p_project_id;
    return query
    select 'ya_registrada'::public.register_outcome,
           case when v_own_project then v_existing.id end,
           (select p.code from public.projects p where p.id = v_existing.project_id and v_own_project),
           (select p.name from public.projects p where p.id = v_existing.project_id and v_own_project),
           case when v_own_project then v_existing.status end,
           null::text, null::text;
    return;
  end if;

  insert into public.people (full_name, cedula_hmac, cedula_last4, company, role, project_id, created_by)
  values (v_name, p_cedula_hmac, p_last4, v_company, p_role, p_project_id, v_uid)
  returning id into v_id;
  insert into public.person_credentials (person_id, key_hash, key_issued_at, key_expires_at)
  values (v_id, extensions.crypt(p_cedula_hmac || ':' || p_key_mac, extensions.gen_salt('bf', 10)), now(), now() + make_interval(days => c_key_days));
  -- Whatever was tried against this cédula before she was registered does not count against her.
  delete from public.access_digest_failures d where d.cedula_hmac = p_cedula_hmac;
  delete from public.access_attempts a where a.cedula_hmac = p_cedula_hmac;
  insert into public.people_events (person_id, event, actor, actor_name, project_id)
  values (v_id, 'registrada', v_uid, left(public.author_display_name(), 120), p_project_id);

  return query
  select 'registrada'::public.register_outcome, v_id, null::text, null::text, null::public.person_status, p.code, p.name
  from public.projects p where p.id = p_project_id;
end;
$$;

revoke execute on function public.register_person(uuid, text, text, text, text, public.claimable_role, text) from public, anon;
grant execute on function public.register_person(uuid, text, text, text, text, public.claimable_role, text) to authenticated;

-- Gives a person back her way in: the PIN and any key outstanding stop working, the account she was bound to loses
-- its role AT ONCE (and its assignment, through the trigger), every count of failed attempts against her is cleared (a
-- locked person, or one whose PIN or key was closed by ten failures, can be reset) and a new one-time key — whose digest
-- the server sends — is the only way in. The same authority as retiring: the office anyone, a resident her own project's
-- storekeepers. It works for a registered person who never activated: it gives her the first key. A retired person is
-- reinstated first. The lock of her access is taken first, so no entry in flight can use the old key or PIN afterwards.
create function public.reset_access(p_person_id uuid, p_key_mac text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_key_days constant integer := 7;
  v_uid uuid := auth.uid();
  v_person public.people;
begin
  if v_uid is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'No puedes restablecer a esa persona.' using errcode = '42501';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null or not public.access_may_manage(v_person.role, v_person.project_id) then
    raise exception 'No puedes restablecer a esa persona.' using errcode = '42501';
  end if;
  if not public.access_mac_ok(p_key_mac) then
    raise exception 'La solicitud está incompleta.' using errcode = '22023';
  end if;
  if v_person.status = 'retirado' then
    raise exception 'Esa persona está retirada.' using errcode = '22023';
  end if;
  perform public.access_count_issue();

  update public.people set status = 'registrada', user_id = null where id = v_person.id;
  update public.person_credentials
  set pin_hash = null, pin_set_at = null,
      key_hash = extensions.crypt(v_person.cedula_hmac || ':' || p_key_mac, extensions.gen_salt('bf', 10)), key_issued_at = now(),
      key_expires_at = now() + make_interval(days => c_key_days)
  where person_id = v_person.id;
  delete from public.access_digest_failures d where d.cedula_hmac = v_person.cedula_hmac;
  delete from public.access_attempts a where a.cedula_hmac = v_person.cedula_hmac;
  insert into public.people_events (person_id, event, actor, actor_name, account_id)
  values (v_person.id, 'clave_restablecida', v_uid, left(public.author_display_name(), 120), v_person.user_id);
end;
$$;

revoke execute on function public.reset_access(uuid, text) from public, anon;
grant execute on function public.reset_access(uuid, text) to authenticated;

-- ─── The people an approver can manage ───────────────────────────────────────

-- The people of the caller's project, so that a resident has the id `retire_person` and `reset_access` take: the
-- storekeepers of the project she works on today, registered or active, not the retired; the office, every person.
-- `can_retire` says whether the caller may retire her (and reset her); the last security event says whether someone
-- entered on another phone or the person was locked out by failed attempts, so an intrusion is noticed. Never the digest. Names first, a page at a time.
create function public.people_of_my_project(
  p_limit integer, p_offset integer,
  p_search text default null, p_status public.person_status default null,
  p_role public.claimable_role default null, p_project uuid default null
)
returns table (
  id uuid,
  full_name text,
  cedula_last4 text,
  company text,
  role public.claimable_role,
  status public.person_status,
  project_id uuid,
  project_code text,
  project_name text,
  since timestamptz,
  can_retire boolean,
  -- Her PIN or her key was closed by ten failed attempts: only a reset opens it.
  blocked boolean,
  -- The latest thing worth reading on her row: registered, activated, entered on another phone (14 days), locked
  -- by failed attempts (14 days), or her access reset. A reset after a warning takes its place.
  last_event public.person_event,
  last_event_at timestamptz,
  -- What the CALLER may do with her, computed here so the screens keep no copy of the rules.
  can_reset boolean,
  can_reinstate boolean,
  can_move boolean,
  -- An email account joined to her, and whether it no longer matches (not confirmed, or no longer her field role).
  has_linked_email boolean,
  linked_email_mismatch boolean,
  -- When she asked, from the app, for her account to be deleted.
  deletion_requested_at timestamptz
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo quien registra personas ve a las personas de la obra.' using errcode = '42501';
  end if;

  return query
  select
    x.id, x.full_name, x.cedula_last4, x.company, x.role, x.status, x.project_id, pr.code, pr.name,
    coalesce(x.activated_at, x.created_at),
    x.status <> 'retirado',
    exists (select 1 from public.access_digest_failures d where d.cedula_hmac = x.cedula_hmac and d.hard_locked_at is not null),
    ev.event,
    ev.created_at,
    x.status <> 'retirado',
    public.jwt_role() = 'admin' and x.status = 'retirado',
    public.jwt_role() = 'admin' and x.status <> 'retirado',
    exists (select 1 from public.person_accounts b where b.person_id = x.id and b.source = 'enlace_oficina'),
    exists (select 1 from public.person_accounts b where b.person_id = x.id and b.source = 'enlace_oficina'
            and not public.access_linked_valid(b.account_id, x.role)),
    x.deletion_requested_at
  from public.people x
  left join public.projects pr on pr.id = x.project_id
  left join lateral (
    select e.event, e.created_at from public.people_events e
    where e.person_id = x.id
      and (e.event in ('registrada', 'activada', 'clave_restablecida')
           or (e.event in ('entro_en_otro_telefono', 'bloqueada') and e.created_at > now() - interval '14 days'))
    order by e.created_at desc limit 1
  ) ev on true
  where x.erased_at is null
    and (nullif(btrim(p_search), '') is null
         or lower(x.full_name) like replace(replace(replace(lower(btrim(p_search)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or lower(x.full_name) like '% ' || replace(replace(replace(lower(btrim(p_search)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or x.cedula_last4 = btrim(p_search))
    and (p_status is null or x.status = p_status)
    and (p_role is null or x.role = p_role)
    and (p_project is null or x.project_id = p_project)
    and (public.jwt_role() = 'admin'
         or (x.status <> 'retirado' and x.role = 'almacenista'
             and exists (select 1 from public.project_assignments mine
                         where mine.user_id = auth.uid() and mine.ended_at is null and mine.project_id = x.project_id)))
  order by x.full_name, x.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$$;

revoke execute on function public.people_of_my_project(integer, integer, text, public.person_status, public.claimable_role, uuid) from public, anon;
grant execute on function public.people_of_my_project(integer, integer, text, public.person_status, public.claimable_role, uuid) to authenticated;

-- ─── Joining an email account to a person ───────────────────────────────────

-- The office joins a person to the account she already has with an email (a resident who enters the web with correo and
-- password): from then on what that account did is hers too, and what she does from her phone is read next to it. The
-- email account keeps working as it did. The one that knows how: the digest's lock first (like every change of a person),
-- the account looked up by email (an account with none — a phone's — never matches), refused when it already belongs to
-- another person, and kept in `person_accounts` with who joined it and when. A person with no project of her own takes
-- the projects of that account if her phone has none (see `access_assign`).
create function public.access_link_account(p_person uuid, p_email text, p_actor uuid, p_actor_name text) returns public.link_outcome
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_person public.people;
  v_account auth.users;
  v_mail text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v_person from public.people p where p.id = p_person and p.erased_at is null;
  if not found then
    return 'persona_no_encontrada';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('access:' || v_person.cedula_hmac, 0));
  select * into v_person from public.people p where p.id = p_person and p.erased_at is null for update;
  if not found then
    return 'persona_no_encontrada';
  end if;

  select * into v_account from auth.users u where u.email is not null and lower(u.email) = v_mail limit 1;
  if not found then
    return 'cuenta_desconocida';
  end if;
  if exists (select 1 from public.person_accounts b where b.account_id = v_account.id and b.person_id <> p_person)
     or exists (select 1 from public.people x where x.user_id = v_account.id and x.id <> p_person) then
    return 'cuenta_ya_unida';
  end if;
  if exists (select 1 from public.person_accounts b where b.account_id = v_account.id and b.person_id = p_person) then
    return 'unida';
  end if;
  -- Only an account that is the person's own kind: confirmed email, not a phone's, and the very field role she holds (never
  -- an administrator, a leader, the office, the reminder robot or a technician: what that account reads is not hers to read).
  if v_account.email_confirmed_at is null
     or coalesce(v_account.raw_app_meta_data ->> 'provider', '') = 'anonymous'
     or v_account.raw_app_meta_data ->> 'role' is distinct from v_person.role::text then
    return 'cuenta_no_permitida';
  end if;

  if not public.access_remember_binding(p_person, v_account.id, 'enlace_oficina', p_actor) then
    return 'cuenta_ya_unida';
  end if;
  insert into public.people_events (person_id, event, actor, actor_name, account_id, project_id)
  values (p_person, 'cuenta_unida', p_actor, p_actor_name, v_account.id, v_person.project_id);
  if v_person.status = 'activo' and v_person.user_id is not null then
    perform public.access_assign(v_person.id, v_person.user_id);
  end if;
  return 'unida';
end;
$$;

revoke execute on function public.access_link_account(uuid, text, uuid, text) from public, anon, authenticated;

create function public.link_person_account(p_person_id uuid, p_email text) returns public.link_outcome
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mail text := btrim(coalesce(p_email, ''));
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo la oficina une cuentas.' using errcode = '42501';
  end if;
  if char_length(v_mail) not between 3 and 254 or v_mail !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'Faltan datos.' using errcode = '22023';
  end if;
  return public.access_link_account(p_person_id, v_mail, auth.uid(), left(public.author_display_name(), 120));
end;
$$;

revoke execute on function public.link_person_account(uuid, text) from public, anon;
grant execute on function public.link_person_account(uuid, text) to authenticated;

-- Takes an email account away from a person: from then on its rows are no longer in her «mine». While she has not activated
-- it is the office's to undo without a word; once she has, it needs a reason in writing (kept with the event). The
-- assignments she inherited stay (they are her phone's now); the email account keeps working as it did.
create function public.unlink_person_account(p_person_id uuid, p_email text, p_reason text default null)
returns table (outcome public.unlink_outcome, ended_assignments integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
  v_account uuid;
  v_mail text := lower(btrim(coalesce(p_email, '')));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_ended integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo la oficina desune cuentas.' using errcode = '42501';
  end if;
  if char_length(v_mail) not between 3 and 254 or (v_reason is not null and char_length(v_reason) > 200) then
    raise exception 'Faltan datos.' using errcode = '22023';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null then
    return query select 'persona_no_encontrada'::public.unlink_outcome, 0;
    return;
  end if;
  select b.account_id into v_account from public.person_accounts b
  join auth.users u on u.id = b.account_id
  where b.person_id = p_person_id and b.source = 'enlace_oficina' and u.email is not null and lower(u.email) = v_mail;
  if v_account is null then
    return query select 'cuenta_no_unida'::public.unlink_outcome, 0;
    return;
  end if;
  if v_person.status <> 'registrada' and v_reason is null then
    return query select 'motivo_requerido'::public.unlink_outcome, 0;
    return;
  end if;
  delete from public.person_accounts where account_id = v_account and person_id = p_person_id;
  -- What the join gave her goes with it: the projects she inherited (marked by their origin) end; those the office gave
  -- her directly stay.
  with ended as (
    update public.project_assignments a set ended_at = now(), ended_by = auth.uid()
    where a.ended_at is null and a.origin = 'heredada de la cuenta de correo unida por la oficina'
      and (a.user_id = v_person.user_id
           or a.user_id in (select b.account_id from public.person_accounts b where b.person_id = p_person_id))
    returning 1
  )
  select count(*) into v_ended from ended;
  insert into public.people_events (person_id, event, actor, actor_name, account_id, project_id, note)
  values (p_person_id, 'cuenta_desunida', auth.uid(), left(public.author_display_name(), 120), v_account, v_person.project_id,
          left(concat_ws(' · ', v_reason, case when v_ended > 0 then format('terminó %s obra(s) heredada(s)', v_ended) end), 200));
  return query select 'desunida'::public.unlink_outcome, v_ended;
end;
$$;

revoke execute on function public.unlink_person_account(uuid, text, text) from public, anon;
grant execute on function public.unlink_person_account(uuid, text, text) to authenticated;

-- ─── Revoking, moving and erasing ────────────────────────────────────────────

-- What retiring and erasing share beyond the status: the email accounts the office joined to her stop working on any project
-- (the phone's assignments end by the trigger of `people`). Returns how many ended. Reinstating does not bring them back.
create function public.access_end_linked_assignments(p_person uuid, p_actor uuid) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ended integer;
begin
  with ended as (
    update public.project_assignments a set ended_at = now(), ended_by = p_actor
    from public.person_accounts b
    where b.person_id = p_person and b.source = 'enlace_oficina' and a.user_id = b.account_id and a.ended_at is null
    returning 1
  )
  select count(*) into v_ended from ended;
  return v_ended;
end;
$$;

revoke execute on function public.access_end_linked_assignments(uuid, uuid) from public, anon, authenticated;

-- Retires a person: her role stops applying at once (`jwt_role()` asks for an active person), her assignment ends
-- through the trigger of `people`, any key outstanding stops working and the event is kept. The office retires anyone;
-- a resident, the storekeeper of the project she works on today. A retired person cannot enter again.
create function public.retire_person(p_person_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_person public.people;
  v_ended integer;
begin
  if v_uid is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'No puedes retirar a esa persona.' using errcode = '42501';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null or not public.access_may_manage(v_person.role, v_person.project_id) then
    raise exception 'No puedes retirar a esa persona.' using errcode = '42501';
  end if;
  if v_person.status = 'retirado' then
    raise exception 'Esa persona ya está retirada.' using errcode = '22023';
  end if;

  update public.people set status = 'retirado', retired_at = now(), retired_by = v_uid where id = v_person.id;
  update public.person_credentials set key_hash = null, key_expires_at = null where person_id = v_person.id;
  -- The email accounts the office joined to her stop working on any project too: a retired person has no project on the
  -- web either. (Their role in Supabase is the owner's to take away; reinstating her does NOT bring these back.)
  v_ended := public.access_end_linked_assignments(v_person.id, v_uid);
  insert into public.people_events (person_id, event, actor, actor_name, account_id, note)
  values (v_person.id, 'retirada', v_uid, left(public.author_display_name(), 120), v_person.user_id,
          case when v_ended > 0 then format('terminó %s obra(s) de su cuenta de correo unida', v_ended) end);
end;
$$;

revoke execute on function public.retire_person(uuid) from public, anon;
grant execute on function public.retire_person(uuid) to authenticated;

-- Undoes a retirement made by mistake: only the office. A person who had a PIN is active again, on the account she
-- was bound to, and her project comes back; one who never activated is registered again and needs a new key
-- (`reset_access`). The event is kept next to the retirement.
create function public.reinstate_person(p_person_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
  v_active boolean;
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina reintegra a una persona.' using errcode = '42501';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null or v_person.status <> 'retirado' or v_person.erased_at is not null then
    raise exception 'Esa persona no está retirada.' using errcode = '22023';
  end if;
  select c.pin_hash is not null into v_active from public.person_credentials c where c.person_id = v_person.id;
  update public.people
  set status = case when v_active and user_id is not null then 'activo'::public.person_status else 'registrada'::public.person_status end,
      retired_at = null, retired_by = null
  where id = v_person.id;
  if v_active and v_person.user_id is not null then
    perform public.access_assign(v_person.id, v_person.user_id);
  end if;
  insert into public.people_events (person_id, event, actor, actor_name, account_id)
  values (v_person.id, 'reinstalada', auth.uid(), left(public.author_display_name(), 120), v_person.user_id);
end;
$$;

revoke execute on function public.reinstate_person(uuid) from public, anon;
grant execute on function public.reinstate_person(uuid) to authenticated;

-- Moves a person to another project, or gives one to a person imported with none, even if she has not activated yet
-- (her account will be put on it when she does): only the office. Her account, if she has one, leaves the old project
-- and joins the new one in the same statement. The event keeps the new project.
create function public.move_person(p_person_id uuid, p_project_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina cambia a una persona de obra.' using errcode = '42501';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null or v_person.status = 'retirado' then
    raise exception 'Esa persona no está registrada o está retirada.' using errcode = '22023';
  end if;
  if p_project_id is null or p_project_id = v_person.project_id
     or not exists (select 1 from public.projects p where p.id = p_project_id and p.active) then
    raise exception 'La obra no existe, no está activa o ya es la de la persona.' using errcode = '22023';
  end if;
  update public.people set project_id = p_project_id where id = v_person.id;
  if v_person.status = 'activo' and v_person.user_id is not null then
    perform public.access_assign(v_person.id, v_person.user_id);
  end if;
  insert into public.people_events (person_id, event, actor, actor_name, account_id, project_id)
  values (v_person.id, 'movida', auth.uid(), left(public.author_display_name(), 120), v_person.user_id, p_project_id);
end;
$$;

revoke execute on function public.move_person(uuid, uuid) from public, anon;
grant execute on function public.move_person(uuid, uuid) to authenticated;

-- Blanks a person who never activated (Ley 1581: the name, the company and the digest of someone who was registered
-- and never came): the row stays, retired and marked, and the cédula can be registered again. Only the office.
create function public.erase_person(p_person_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
  v_ended integer;
  v_phones uuid[];
  v_accounts uuid[];
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina borra a una persona.' using errcode = '42501';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null or v_person.erased_at is not null then
    raise exception 'Esa persona no existe o ya fue borrada.' using errcode = '22023';
  end if;
  -- Everything retiring does: her phone loses its role and its project (the trigger of `people`), the email accounts joined
  -- to her stop working on any project, and any key outstanding stops.
  v_ended := public.access_end_linked_assignments(v_person.id, auth.uid());
  select coalesce(array_agg(x.a), '{}') into v_phones from (
    select b.account_id as a from public.person_accounts b where b.person_id = v_person.id and b.source <> 'enlace_oficina'
    union select v_person.user_id where v_person.user_id is not null) x;
  select coalesce(array_agg(x.a), '{}') into v_accounts from (
    select b.account_id as a from public.person_accounts b where b.person_id = v_person.id
    union select v_person.user_id where v_person.user_id is not null) x;
  -- Then the erasing: what goes is her name, company, cédula (the digest and the last four), PIN and key, the copies of her
  -- name on her own events and on the events of others where she was the actor and on the assignments of her phones, and her links to email accounts (so that such an account
  -- can be joined to the right person later). Her phones' accounts stay, serving nobody. What stays, on purpose: what she
  -- wrote — `reports.author_name`, the taker of her photos and what was already posted to Discord are records of who did
  -- the work — and the audit of what was done to her record.
  perform set_config('klima.erasing', v_person.id::text, true);
  update public.people_events set actor_name = 'Persona eliminada'
  where actor_name is not null
    and ((person_id = v_person.id and (actor = any (v_phones) or actor_name = v_person.full_name)) or actor = any (v_accounts));
  perform set_config('klima.erasing', '', true);
  update public.project_assignments set user_name = 'Persona eliminada' where user_id = any (v_phones);
  delete from public.person_accounts where person_id = v_person.id and source = 'enlace_oficina';
  update public.people
  set full_name = 'Borrado', company = 'Borrado', cedula_last4 = '0000',
      cedula_hmac = encode(sha256(extensions.gen_random_bytes(32)), 'hex'),
      status = 'retirado', retired_at = coalesce(retired_at, now()), retired_by = coalesce(retired_by, auth.uid()), erased_at = now(),
      deletion_requested_at = null
  where id = v_person.id;
  update public.person_credentials set key_hash = null, key_expires_at = null, pin_hash = null where person_id = v_person.id;
  insert into public.people_events (person_id, event, actor, actor_name, note)
  values (v_person.id, 'borrada', auth.uid(), left(public.author_display_name(), 120),
          case when v_ended > 0 then format('terminó %s obra(s) de su cuenta de correo unida', v_ended) end);
end;
$$;

revoke execute on function public.erase_person(uuid) from public, anon;
grant execute on function public.erase_person(uuid) to authenticated;

-- The person asks, from the app, for her account to be deleted. Only the account bound to her can ask, and nothing is
-- deleted by this: it leaves a request the office sees, the first time stamped and the same answer on every repeat.
create function public.request_my_deletion() returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.access_is_device() then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  select * into v_person from public.people p where p.user_id = v_uid and p.status = 'activo';
  if not found then
    raise exception 'Esta cuenta no está ligada a una persona activa.' using errcode = '42501';
  end if;
  perform public.access_lock_person(v_person.id);
  select * into v_person from public.people p where p.id = v_person.id for update;
  if v_person.user_id is distinct from v_uid or v_person.status <> 'activo' then
    raise exception 'Esta cuenta no está ligada a una persona activa.' using errcode = '42501';
  end if;
  if v_person.deletion_requested_at is null then
    update public.people set deletion_requested_at = clock_timestamp() where id = v_person.id
    returning deletion_requested_at into v_person.deletion_requested_at;
    insert into public.people_events (person_id, event, actor, actor_name, account_id)
    values (v_person.id, 'eliminacion_solicitada', v_uid, null, v_uid);
  end if;
  return v_person.deletion_requested_at;
end;
$$;

revoke execute on function public.request_my_deletion() from public, anon;
grant execute on function public.request_my_deletion() to authenticated;

-- Corrects the role of a person who has not activated yet (the office only, audited): a wrong one is no longer a reason to
-- register her again, which her cédula forbids. Once she has activated, her role is not changed from here.
create function public.change_person_role(p_person_id uuid, p_role public.claimable_role) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo la oficina cambia el cargo.' using errcode = '42501';
  end if;
  v_person := public.access_lock_person(p_person_id);
  if v_person.id is null or v_person.erased_at is not null then
    raise exception 'Esa persona no existe.' using errcode = '22023';
  end if;
  if v_person.status <> 'registrada' or v_person.activated_at is not null then
    raise exception 'El cargo solo se cambia a quien todavía no activó su cuenta.' using errcode = '22023';
  end if;
  if v_person.role = p_role then
    return;
  end if;
  update public.people set role = p_role where id = v_person.id;
  insert into public.people_events (person_id, event, actor, actor_name, note)
  values (v_person.id, 'cargo_cambiado', auth.uid(), left(public.author_display_name(), 120),
          format('de %s a %s', v_person.role, p_role));
end;
$$;

revoke execute on function public.change_person_role(uuid, public.claimable_role) from public, anon;
grant execute on function public.change_person_role(uuid, public.claimable_role) to authenticated;

-- ─── The import ──────────────────────────────────────────────────────────────

-- The office's bulk import of the company's staff list: up to 300 rows of `{ cedula_hmac, last4, name, company, role,
-- project_id? }`, the digests computed by the server. Each row goes through the same rules as `register_person` and
-- the same audit, with the actor's name — but NO KEY is issued (keys are given one by one, with `reset_access`, when
-- they are handed over, so no list of keys ever exists), and the project is optional. It answers, for each row in
-- order, only its place and its outcome: one bad row never rejects the batch, a cédula twice in the file is told on its
-- second row, and importing the same file again creates nothing new. Only the office.
create function public.access_register_rows(p_rows jsonb, p_actor uuid, p_actor_name text) returns table (idx integer, outcome public.import_outcome, email_outcome public.link_outcome)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c_max_rows constant integer := 300;
  v_row record;
  v_hmac text;
  v_last4 text;
  v_name text;
  v_company text;
  v_role public.claimable_role;
  v_project_text text;
  v_project uuid;
  v_seen text[] := '{}';
  v_id uuid;
  v_old_name text;
  v_old_status public.person_status;
  v_email text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > c_max_rows then
    raise exception 'El listado no es válido o tiene demasiadas filas.' using errcode = '22023';
  end if;

  -- Every lock of the file first and in the order of the digests, so two imports that share cédulas cannot wait on each
  -- other in opposite orders. (A lock is reentrant: the rows below find theirs held.)
  for v_hmac in select distinct x.h from (select i.value ->> 'cedula_hmac' as h from jsonb_array_elements(p_rows) i) x
                where x.h ~ '^[0-9a-f]{64}$' order by x.h loop
    perform pg_advisory_xact_lock(hashtextextended('access:' || v_hmac, 0));
  end loop;

  for v_row in select e.value as item, (e.ordinality - 1)::integer as place from jsonb_array_elements(p_rows) with ordinality as e loop
    idx := v_row.place;
    v_hmac := v_row.item ->> 'cedula_hmac';
    v_last4 := v_row.item ->> 'last4';
    v_name := btrim(coalesce(v_row.item ->> 'name', ''));
    v_company := btrim(coalesce(v_row.item ->> 'company', ''));
    v_project_text := nullif(v_row.item ->> 'project_id', '');
    v_role := null;
    v_project := null;
    email_outcome := null;
    v_email := nullif(btrim(coalesce(v_row.item ->> 'email', '')), '');

    if v_hmac is null or v_hmac !~ '^[0-9a-f]{64}$' or v_last4 is null or v_last4 !~ '^[0-9]{4}$' then
      outcome := 'cedula_invalida';
      return next;
      continue;
    end if;
    begin
      v_role := (v_row.item ->> 'role')::public.claimable_role;
    exception when invalid_text_representation then
      v_role := null;
    end;
    if v_role is null then
      outcome := 'rol_invalido';
      return next;
      continue;
    end if;
    if char_length(v_name) not between 3 and 120 or char_length(v_company) not between 1 and 80
       or (v_project_text is not null and v_project_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      outcome := 'datos_invalidos';
      return next;
      continue;
    end if;
    if v_project_text is not null then
      v_project := v_project_text::uuid;
      if not exists (select 1 from public.projects p where p.id = v_project and p.active) then
        outcome := 'datos_invalidos';
        return next;
        continue;
      end if;
    end if;
    if v_hmac = any (v_seen) then
      outcome := 'duplicada_en_el_archivo';
      return next;
      continue;
    end if;
    v_seen := v_seen || v_hmac;

    perform pg_advisory_xact_lock(hashtextextended('access:' || v_hmac, 0));
    select x.id, x.full_name, x.status into v_id, v_old_name, v_old_status from public.people x where x.cedula_hmac = v_hmac;
    if v_id is not null then
      outcome := 'ya_registrada';
      -- A name corrected in the list updates a person who has not activated yet; one who has is never changed by a load.
      if v_old_status = 'registrada' and v_old_name <> v_name then
        update public.people set full_name = v_name where id = v_id;
        insert into public.people_events (person_id, event, actor, actor_name, note)
        values (v_id, 'datos_corregidos', p_actor, p_actor_name, 'nombre corregido por el listado');
        outcome := 'actualizada';
      end if;
      if v_email is not null then
        email_outcome := public.access_link_account(v_id, v_email, p_actor, p_actor_name);
      end if;
      return next;
      continue;
    end if;
    insert into public.people (full_name, cedula_hmac, cedula_last4, company, role, project_id, created_by)
    values (v_name, v_hmac, v_last4, v_company, v_role, v_project, p_actor)
    returning id into v_id;
    insert into public.person_credentials (person_id) values (v_id);
    insert into public.people_events (person_id, event, actor, actor_name, project_id)
    values (v_id, 'registrada', p_actor, p_actor_name, v_project);
    outcome := 'creada';
    if v_email is not null then
      email_outcome := public.access_link_account(v_id, v_email, p_actor, p_actor_name);
    end if;
    return next;
  end loop;
end;
$$;

revoke execute on function public.access_register_rows(jsonb, uuid, text) from public, anon, authenticated;

create function public.register_people_bulk(p_rows jsonb) returns table (idx integer, outcome public.import_outcome, email_outcome public.link_outcome)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo la oficina importa personas.' using errcode = '42501';
  end if;
  return query select * from public.access_register_rows(p_rows, auth.uid(), left(public.author_display_name(), 120));
end;
$$;

revoke execute on function public.register_people_bulk(jsonb) from public, anon;
grant execute on function public.register_people_bulk(jsonb) to authenticated;

-- The same load for the DATABASE OWNER, for the company's staff list before anyone is in the app: run from the owner's
-- own connection (`web/scripts/load-people.ts`), never from the API — nobody holds a grant on it, `service_role`
-- included. The rows go through exactly the rules of the office's import, with no key issued. Each call leaves ONE line
-- in `people_maintenance_loads` with the counts (never a name or a number) and every person it creates a `registrada`
-- event whose actor is no account and whose name says it was a maintenance load.
create table public.people_maintenance_loads (
  id uuid primary key default gen_random_uuid(),
  loaded_at timestamptz not null default clock_timestamp(),
  loaded_by text not null default session_user,
  -- `carga`, or `canario_restablecido` when the owner replaced the pepper canary (counts then all zero).
  action text not null default 'carga' check (action in ('carga', 'canario_restablecido')),
  rows_received integer not null,
  created integer not null,
  already_registered integer not null,
  refused integer not null
);
alter table public.people_maintenance_loads enable row level security;
revoke all on public.people_maintenance_loads from public, anon, authenticated;

-- The database owner replaces the pepper canary: when the first value written was a wrong pepper (a load or a first
-- registration with the wrong one), or the pepper was changed on purpose with every person registered again. The next trusted
-- use writes the new one. It leaves a line in the maintenance log with who and when, and no secret. No API role may call it.
create function public.reset_pepper_canary() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.access_pepper_canary;
  insert into public.people_maintenance_loads (action, rows_received, created, already_registered, refused)
  values ('canario_restablecido', 0, 0, 0, 0);
end;
$$;

revoke execute on function public.reset_pepper_canary() from public, anon, authenticated;

create function public.maintenance_register_people(p_rows jsonb) returns table (idx integer, outcome public.import_outcome, email_outcome public.link_outcome)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_all jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(r) order by r.idx), '[]'::jsonb) into v_all
  from public.access_register_rows(p_rows, null, 'carga de mantenimiento') r;
  insert into public.people_maintenance_loads (rows_received, created, already_registered, refused)
  select jsonb_array_length(p_rows),
         count(*) filter (where e ->> 'outcome' = 'creada'),
         count(*) filter (where e ->> 'outcome' in ('ya_registrada', 'actualizada')),
         count(*) filter (where e ->> 'outcome' not in ('creada', 'ya_registrada', 'actualizada'))
  from jsonb_array_elements(v_all) e;
  return query
  select (e ->> 'idx')::integer, (e ->> 'outcome')::public.import_outcome, (e ->> 'email_outcome')::public.link_outcome
  from jsonb_array_elements(v_all) e
  order by 1;
end;
$$;

revoke execute on function public.maintenance_register_people(jsonb) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke execute on function public.maintenance_register_people(jsonb) from service_role;
    revoke execute on function public.access_register_rows(jsonb, uuid, text) from service_role;
    revoke execute on function public.reset_pepper_canary() from service_role;
    revoke all on public.people_maintenance_loads from service_role;
    revoke all on public.access_pepper_canary from service_role;
  end if;
end
$$;

-- ─── The switch ──────────────────────────────────────────────────────────────

-- Opens or closes the way in for everyone: while closed, activation and sign-in answer `no_disponible`. Only the
-- office; every change is kept, with who made it.
create function public.set_cedula_access(p_enabled boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina cambia esto.' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'Faltan datos.' using errcode = '22023';
  end if;
  insert into public.access_settings_log (changed_by, changed_by_name, before, after)
  select auth.uid(), left(public.author_display_name(), 120), to_jsonb(s), to_jsonb(s) || jsonb_build_object('cedula_access_enabled', p_enabled)
  from public.access_settings s;
  update public.access_settings set cedula_access_enabled = p_enabled, updated_at = now(), updated_by = auth.uid();
end;
$$;

revoke execute on function public.set_cedula_access(boolean) from public, anon;
grant execute on function public.set_cedula_access(boolean) to authenticated;

-- ─── What is «mine» follows the person ───────────────────────────────────────
-- A person's history is read through `public.my_accounts()` — every account ever bound to her — and not through the
-- account of the phone in her hand: her reports, the reports' files, her visitors, her presence facts. What is WRITTEN still
-- records the account that wrote it (the author of a new report is the session's); nothing already written is changed.
-- Each statement below is the policy or function as it was with `= auth.uid()` on the author's column read as
-- `in (select public.my_accounts())`: for an account with no person that is the same answer.
alter policy reports_select on public.reports
  using (
    public.is_supervisor()
    or author_id in (select public.my_accounts())
    or public.is_project_member(project_id)
    or public.leads_project(project_id)
  );
alter policy om_visitor_reports_select on public.om_visitor_reports
  using (reporter_id in (select public.my_accounts()) or public.is_supervisor());
-- (Presence events and location pings stay per ACCOUNT: the person's history covers her reports and their files, her month,
-- her blockers and her visitors, and never where she was.)

-- can_read_visitor_report
create or replace function public.can_read_visitor_report(p_report_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- The window between this migration and the one that creates the table DENIES, never errors.
  if to_regclass('public.om_visitor_reports') is null then
    return false;
  end if;
  return exists (
    select 1 from public.om_visitor_reports r
    where r.id = p_report_id and (r.reporter_id in (select public.my_accounts()) or public.is_supervisor())
  );
end;
$function$;

-- visitor_report_detail
create or replace function public.visitor_report_detail(p_report_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'claims', case when r.reporter_id in (select public.my_accounts()) or public.is_auditor() then jsonb_build_object(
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
  where r.id = p_report_id and (r.reporter_id in (select public.my_accounts()) or public.is_supervisor());

  if v_result is null then
    raise exception 'No puedes ver ese reporte.' using errcode = '42501';
  end if;
  return v_result;
end;
$function$;

-- visitor_reports_between
create or replace function public.visitor_reports_between(p_from date, p_to date, p_plate text, p_limit integer, p_offset integer)
 RETURNS TABLE(id uuid, project_id uuid, code text, name text, reporter_name text, reported_at timestamp with time zone, left_at timestamp with time zone, flagged_unknown boolean, unknown_people boolean, not_expected boolean, materials_out boolean, people_count integer, entities text[], plates text[], visit_id uuid, published boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where (r.reporter_id in (select public.my_accounts()) or public.is_supervisor())
    and r.reported_at >= (p_from::timestamp at time zone 'America/Bogota')
    and r.reported_at < ((p_to + 1)::timestamp at time zone 'America/Bogota')
    and (not v_filter or r.id in (
      select y.report_id from public.om_visitor_reviews y where y.plates @> array[v_plate] and not y.failed))
  order by r.reported_at desc, r.id desc
  limit p_limit offset p_offset;
end;
$function$;

-- ─── The listings that read someone else's role ──────────────────────────────
-- Each is the function as it was, with every `<alias>.raw_app_meta_data` read through
-- `public.account_meta(<alias>.id, <alias>.raw_app_meta_data)`: for an account whose metadata has a role that is the
-- same value, so the same answer; for a person approved by cédula it is her role and name.

-- notice_unread: 1 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.notice_unread(p_notice_id uuid)
 RETURNS TABLE(name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      nullif(public.account_meta(u.id, u.raw_app_meta_data) ->> 'name', ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Residente'
    ) as name
  ) who
  where r.notice_id = p_notice_id and r.read_at is null
  order by who.name;
end;
$function$;

-- usage_summary: 1 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.usage_summary(p_from date, p_to date)
 RETURNS TABLE(active_users integer, installed_users integer, reports_sent integer, median_seconds_to_send integer, pct_sent_with_missing integer, pct_inaudible_reviews integer, mic_denied_users integer, offline_sends integer, install_prompts_shown integer, install_accepted integer, reminder_opt_ins integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    and public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' = 'residente';
end;
$function$;

-- usage_by_user: 2 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.usage_by_user(p_from date, p_to date)
 RETURNS TABLE(user_id uuid, full_name text, last_open_at timestamp with time zone, opens integer, reports_sent integer, median_seconds_to_send integer, missing_rate integer, installed boolean, platform text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      nullif(public.account_meta(u.id, u.raw_app_meta_data) ->> 'name', ''),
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
  where public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' = 'residente'
  order by last_open.occurred_at desc nulls last, who.name;
end;
$function$;

-- assign_project: 2 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.assign_project(p_user_id uuid, p_project_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text;
  v_name text;
  v_current uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador asigna obras.' using errcode = '42501';
  end if;

  -- One change at a time per person: two admins saving at once end up with one project, not an error.
  perform pg_advisory_xact_lock(hashtextextended('project_assignments:' || p_user_id::text, 0));

  select public.account_meta(u.id, u.raw_app_meta_data) ->> 'role', public.account_name(public.account_meta(u.id, u.raw_app_meta_data), u.email)
  into v_role, v_name
  from auth.users u
  where u.id = p_user_id;

  if v_role is null or v_role not in ('residente', 'lider_regional', 'admin', 'sst', 'almacenista') then
    raise exception 'Solo quien reporta lleva obra: residentes, líderes regionales, administradores, SST y almacenistas.'
      using errcode = '22023';
  end if;
  if p_project_id is not null
     and not exists (select 1 from public.projects p where p.id = p_project_id and p.active) then
    raise exception 'La obra no existe o ya no está activa.' using errcode = '22023';
  end if;

  select a.project_id into v_current
  from public.project_assignments a
  where a.user_id = p_user_id and a.ended_at is null;

  if v_current is not distinct from p_project_id then
    return;
  end if;

  update public.project_assignments
  set ended_at = now(), ended_by = auth.uid()
  where user_id = p_user_id and ended_at is null;

  if p_project_id is not null then
    insert into public.project_assignments (user_id, user_name, project_id, assigned_by)
    values (p_user_id, v_name, p_project_id, auth.uid());
  end if;
end;
$function$;

-- assignable_people: 5 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.assignable_people(p_limit integer, p_offset integer)
 RETURNS TABLE(user_id uuid, name text, role text, project_id uuid, project_code text, project_name text, assigned_at timestamp with time zone, assigned_by_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador ve las asignaciones.' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    public.account_name(public.account_meta(u.id, u.raw_app_meta_data), u.email),
    public.account_meta(u.id, u.raw_app_meta_data) ->> 'role',
    p.id,
    p.code,
    p.name,
    a.assigned_at,
    case when b.id is not null then public.account_name(public.account_meta(b.id, b.raw_app_meta_data), b.email) end
  from auth.users u
  left join public.project_assignments a on a.user_id = u.id and a.ended_at is null
  left join public.projects p on p.id = a.project_id
  left join auth.users b on b.id = a.assigned_by
  where public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' in ('residente', 'lider_regional', 'sst', 'almacenista')
  order by (a.id is not null), public.account_name(public.account_meta(u.id, u.raw_app_meta_data), u.email), u.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$function$;

-- set_region_leader: 1 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.set_region_leader(p_user_id uuid, p_regions region[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador asigna regionales.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id and public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' = 'lider_regional'
  ) then
    raise exception 'Solo un líder regional lleva regionales.' using errcode = '22023';
  end if;

  delete from public.region_leaders where user_id = p_user_id;

  insert into public.region_leaders (user_id, region, assigned_by)
  select distinct p_user_id, r, auth.uid()
  from unnest(coalesce(p_regions, '{}')) as t (r)
  where r is not null;
end;
$function$;

-- pending_moment_reminders: 3 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.pending_moment_reminders(p_date date, p_moment report_moment)
 RETURNS TABLE(user_id uuid, first_name text, project_code text, project_name text, endpoint text, p256dh text, auth text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede leer esto.' using errcode = '42501';
  end if;

  return query
  select
    a.user_id,
    -- The first word of the name an admin set; never the email.
    split_part(trim(coalesce(public.account_meta(u.id, u.raw_app_meta_data) ->> 'name', '')), ' ', 1),
    p.code,
    p.name,
    s.endpoint,
    s.p256dh,
    s.auth
  from public.project_assignments a
  join auth.users u on u.id = a.user_id
  join public.projects p on p.id = a.project_id
  join public.push_subscriptions s on s.user_id = a.user_id
  cross join lateral (
    select public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' as role,
      public.report_type_of_role(public.account_meta(u.id, u.raw_app_meta_data) ->> 'role') as owes
  ) who
  where a.ended_at is null
    -- The roles that write reports, each at its own moments: anyone else could not send it anyway.
    and (
      who.role in ('residente', 'lider_regional', 'admin')
      or (who.role = 'sst' and p_moment in ('manana', 'tarde'))
      or (who.role = 'almacenista' and p_moment = 'tarde')
    )
    and p.active
    and not p.is_test
    and p.under_construction
    and not exists (
      select 1 from public.reports r
      where r.author_id = a.user_id
        and r.report_date = p_date
        and r.report_type = who.owes
        and (r.moment = p_moment or (who.owes = 'almacen' and r.moment = 'mediodia'))
    )
    and not exists (
      select 1 from public.reminder_claims c
      where c.user_id = a.user_id
        and c.reminder_date = p_date
        and c.slot = p_moment::text::public.reminder_slot
    )
  order by a.user_id, s.created_at;
end;
$function$;

-- pending_office_reminders: 2 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.pending_office_reminders(p_date date)
 RETURNS TABLE(user_id uuid, first_name text, endpoint text, p256dh text, auth text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not public.is_reminder_bot() then
    raise exception 'Solo el robot de recordatorios puede leer esto.' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    split_part(trim(coalesce(public.account_meta(u.id, u.raw_app_meta_data) ->> 'name', '')), ' ', 1),
    s.endpoint,
    s.p256dh,
    s.auth
  from auth.users u
  join public.push_subscriptions s on s.user_id = u.id
  where public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' in ('admin', 'lider_regional')
    and not exists (
      select 1 from public.notices n
      where n.created_by = u.id
        and n.kind = 'reporte_oficina'
        and n.created_at >= p_date::timestamp at time zone 'America/Bogota'
        and n.created_at < (p_date + 1)::timestamp at time zone 'America/Bogota'
    )
    and not exists (
      select 1 from public.reminder_claims c
      where c.user_id = u.id and c.reminder_date = p_date and c.slot = 'oficina'
    )
  order by u.id, s.created_at;
end;
$function$;

-- weekly_compliance: 2 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.weekly_compliance(p_date date)
 RETURNS TABLE(user_id uuid, full_name text, project_code text, covered integer, possible integer, streak integer, today_moments report_moment[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_monday date := date_trunc('week', p_date)::date;
  v_since date := p_date - 366;
begin
  if public.jwt_role() not in ('admin', 'coordinador', 'calidad', 'lider_regional', 'residente', 'sst', 'almacenista') then
    raise exception 'Solo quien usa la app ve la tabla de la semana.' using errcode = '42501';
  end if;

  return query
  with assigned as (
    select a.user_id as person, public.account_name(public.account_meta(u.id, u.raw_app_meta_data), u.email) as name, p.code,
           -- One row per PERSON: her accounts (phone, joined email) are one, and the row is the phone she holds now.
           coalesce((select b.person_id from public.person_accounts b where b.account_id = a.user_id), a.user_id) as who,
           case when exists (select 1 from public.people pp where pp.user_id = a.user_id) then 0 else 1 end as rank
    from public.project_assignments a
    join auth.users u on u.id = a.user_id
    join public.projects p on p.id = a.project_id
    where a.ended_at is null
      and p.active
      and not p.is_test
      and public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' in ('residente', 'lider_regional', 'admin')
  ),
  people as (
    select distinct on (x.who) x.person, x.name, x.code
    from assigned x
    order by x.who, x.rank, x.person
  ),
  -- Each day and moment someone reported in, on a real project, once.
  -- (Read through the accounts of the person of each one: what she sent from another phone counts as hers.)
  sent as (
    select distinct pe.person as person, r.report_date as day, r.moment
    from people pe
    cross join lateral public.accounts_of(pe.person) as acc (id)
    join public.reports r on r.author_id = acc.id
    join public.projects p on p.id = r.project_id
    where r.report_type = 'obra'
      and not p.is_test
      and r.report_date between v_since and p_date
  ),
  full_days as (
    select s.person, s.day
    from sent s
    where extract(isodow from s.day) < 7
    group by s.person, s.day
    having count(*) = 3
  ),
  -- The last working day before p_date that was not full.
  last_gap as (
    select pe.person, max(h.day) as day
    from people pe
    cross join (
      select v_since + i as day
      from generate_series(0, p_date - 1 - v_since) as t (i)
      where extract(isodow from v_since + i) < 7
    ) h
    where not exists (select 1 from full_days f where f.person = pe.person and f.day = h.day)
    group by pe.person
  ),
  -- The week's 18 moments, Monday to Saturday.
  week as (
    select v_monday + i as day, m.moment
    from generate_series(0, 5) as t (i)
    cross join unnest(enum_range(null::public.report_moment)) as m (moment)
  ),
  -- A moment was someone's when a project of theirs (a real one) was in force
  -- during it, or when they reported in it.
  theirs as (
    select pe.person, count(*) as moments
    from people pe
    join week w on exists (
        select 1
        from public.project_assignments a
        join public.projects p on p.id = a.project_id
        where a.user_id = pe.person
          and not p.is_test
          and (w.day, w.moment)
            >= ((a.assigned_at at time zone 'America/Bogota')::date, public.moment_of(a.assigned_at))
          and (
            a.ended_at is null
            or (w.day, w.moment)
              <= ((a.ended_at at time zone 'America/Bogota')::date, public.moment_of(a.ended_at))
          )
      )
      or exists (select 1 from sent s where s.person = pe.person and s.day = w.day and s.moment = w.moment)
    group by pe.person
  )
  select
    pe.person,
    pe.name,
    pe.code,
    (select count(*) from sent s
      where s.person = pe.person and s.day >= v_monday and extract(isodow from s.day) < 7)::integer,
    coalesce((select t.moments from theirs t where t.person = pe.person), 0)::integer,
    (select count(*) from full_days f
      where f.person = pe.person
        and f.day > coalesce((select g.day from last_gap g where g.person = pe.person), v_since - 1))::integer,
    coalesce(
      (select array_agg(s.moment order by s.moment) from sent s where s.person = pe.person and s.day = p_date),
      '{}'
    )
  from people pe
  order by pe.name, pe.person;
end;
$function$;

-- assigned_residents: 1 read(s) of the metadata.
CREATE OR REPLACE FUNCTION public.assigned_residents(p projects)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when public.is_supervisor()
      or public.leads_project(p.id)
      or public.is_project_member(p.id)
      or public.can_report_in(p.id)
    then (
      select count(*)::integer
      from public.project_assignments a
      join auth.users u on u.id = a.user_id
      where a.project_id = p.id
        and a.ended_at is null
        and coalesce(public.account_meta(u.id, u.raw_app_meta_data) ->> 'role', '') not in ('sst', 'almacenista')
    )
  end
$function$;
