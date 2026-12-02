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
-- OTHER people from `auth.users` (listings, reminders, the weekly table, assigning) read it through
-- `account_meta(id, raw_app_meta_data)`, which gives the token's metadata untouched when it has a role and adds the
-- approved role and name when it has none.
--
-- THE DATABASE IS THE ONLY TRUSTED SWITCH. GoTrue and PostgREST answer to the public key directly, so no flag of the
-- server's routes can be enforced. `claim_settings` (one row) decides: claims are CLOSED until an admin opens them, a
-- project code is REQUIRED (stored as a digest), and the queue of a project is bounded (a window the approver sees,
-- caps per project, per day and per cédula digest, and an expiry). Rejected and expired claims of strangers are
-- blanked after a retention, and every foreign key to `auth.users` of these tables lets the account be deleted.
--
-- The claims never tell the one who makes them anything about the cédula: they are not readable by their author,
-- `claim_account` does the same lookups and the same insert whether the cédula is known or not, and only the
-- approvers' list says «esta cédula ya tiene un teléfono». No API role reads a digest, by column.
--
-- Three writers that needed no role (location pings, usage events, push subscriptions) now do: with the anonymous
-- sign-up open to the internet, anyone could fill them. A role-less account is refused there by a trigger. (A pending
-- claimant therefore cannot register push: the phone asks `my_account_status()` instead.)
--
-- Additive: new tables, types and functions; `jwt_role`, `author_display_name`, `can_report_in` and the readers of
-- the role are replaced keeping their signature and their answer for everyone who has a role in the token. Run it in
-- its own transaction (`begin; <this file>; commit;`) after 20261202090000, off peak: its foreign keys hold SHARE ROW
-- EXCLUSIVE on `auth.users` and `projects` until the commit. Its first statement sets `lock_timeout` for it. (Run
-- outside a transaction, as the local test does, that statement only warns.)

set local lock_timeout = '3s';

-- ─── Types ───────────────────────────────────────────────────────────────────

create type public.person_status as enum ('activo', 'retirado');
-- The roles a claim can end in. The ones of the office are not here, nor can they be added by a function: they are
-- put by the operator, as before. `trabajador` and `vigilante` enter with their consumer.
create type public.claimable_role as enum ('residente', 'sst', 'almacenista');
create type public.claim_kind as enum ('nuevo', 'cambio_de_telefono', 'traslado');
create type public.claim_status as enum ('pendiente', 'aprobada', 'rechazada', 'vencida');
-- What `claim_account` answers: the phone is told these and nothing more.
create type public.claim_outcome as enum (
  'recibido', 'obra_desconocida', 'consentimiento_no_publicado', 'consentimiento_desactualizado', 'solicitud_pendiente',
  'demasiadas_solicitudes', 'demasiados_codigos', 'reclamos_cerrados', 'cola_llena'
);
create type public.account_status as enum ('sin_reclamar', 'pendiente', 'activa', 'rechazada', 'desactivada');
create type public.person_event as enum ('retirada', 'reinstalada');
-- Why an approver turned a claim down. Kept with the decision for the office; the claimant is told only «no aprobada».
create type public.claim_reject_reason as enum ('no_es_de_aqui', 'datos_incorrectos', 'no_lo_conozco');

-- ─── Tables ──────────────────────────────────────────────────────────────────
-- Every foreign key to `auth.users` is `on delete set null` (the claim attempts, which are only a counter, cascade):
-- deleting an account in the Supabase dashboard is never blocked by what these tables remember about it.

-- The switches and the named limits, one row. Written by `set_claim_settings` (admin) and by migrations.
create table public.claim_settings (
  id boolean primary key default true check (id),
  -- Closed until an admin opens it: `claim_account` answers `reclamos_cerrados` to everyone.
  claims_open boolean not null default false,
  -- A project's code is required to claim; the place chosen in the attendance alone is not enough (its id is no secret).
  claim_requires_code boolean not null default true,
  -- How many pending claims of a project the approver sees, oldest first; the rest the office sees.
  approver_window integer not null default 25 check (approver_window between 1 and 200),
  -- Pending claims of a project: past this, new ones are told `cola_llena`.
  max_pending_per_project integer not null default 100 check (max_pending_per_project >= 1),
  -- Claims of a project from the last 24 hours that are still pending or were approved: a claim an approver rejected
  -- (or that expired) frees its place at once, so the limit is not a lever to lock a project out.
  max_claims_per_project_day integer not null default 40 check (max_claims_per_project_day >= 1),
  -- Claims one ACCOUNT makes in 24 hours, whatever became of them.
  max_claims_per_account_day integer not null default 5 check (max_claims_per_account_day >= 1),
  -- Claims one account makes with the SAME cédula digest in 24 hours (correcting itself over and over). Nothing
  -- counts across accounts: someone else's claims never stop a person from claiming her own cédula.
  max_claims_per_digest_account_day integer not null default 3 check (max_claims_per_digest_account_day >= 1),
  -- A claim nobody decides is closed after these days.
  pending_days integer not null default 14 check (pending_days >= 1),
  -- A rejected or expired claim keeps its name and digest for these days, then it is blanked.
  retention_days integer not null default 30 check (retention_days >= 1),
  -- When the queue's upkeep (expiry, blanking, attempts) last ran: at most once a minute.
  maintenance_at timestamptz not null default '-infinity',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index claim_settings_updated_by_idx on public.claim_settings (updated_by);
insert into public.claim_settings (id) values (true);

-- Every change of the switches and the limits, as it was: who, when, from what to what. Nobody rewrites it.
create table public.claim_settings_log (
  id uuid primary key default gen_random_uuid(),
  changed_by uuid references auth.users (id) on delete set null,
  changed_by_name text,
  changed_at timestamptz not null default now(),
  before jsonb not null,
  after jsonb not null
);
create index claim_settings_log_changed_by_idx on public.claim_settings_log (changed_by);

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
  user_id uuid unique references auth.users (id) on delete set null,
  status public.person_status not null default 'activo',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  retired_by uuid references auth.users (id) on delete set null,
  constraint people_retired_check check ((status = 'retirado') = (retired_at is not null))
);
create index people_created_by_idx on public.people (created_by);
create index people_retired_by_idx on public.people (retired_by);

-- What happened to a person, as it happened.
create table public.people_events (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  event public.person_event not null,
  actor uuid references auth.users (id) on delete set null,
  -- Who the actor was called when she did it: the record outlives her account.
  actor_name text check (char_length(actor_name) <= 120),
  created_at timestamptz not null default now()
);
create index people_events_person_idx on public.people_events (person_id);
create index people_events_actor_idx on public.people_events (actor);

-- The text the person agrees to when she claims; a row enters in its own migration when legal approves it. The
-- newest one is the one a claim must name.
create table public.account_consent_versions (
  version text primary key check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now()
);

-- The code of a project, as a digest: it is shown once, when it is set or rotated.
create table public.project_join_codes (
  project_id uuid primary key references public.projects (id),
  -- sha256(salt || ':' || code), with a random salt of its own per project and per rotation.
  code_sha256 text not null check (code_sha256 ~ '^[0-9a-f]{64}$'),
  code_salt text not null check (code_salt ~ '^[0-9a-f]{32}$'),
  rotated_at timestamptz not null default now(),
  rotated_by uuid references auth.users (id) on delete set null
);
create index project_join_codes_rotated_by_idx on public.project_join_codes (rotated_by);

create table public.account_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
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
  status public.claim_status not null default 'pendiente',
  created_at timestamptz not null default now(),
  -- Null while pending, and for an expiry (nobody decided it).
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decided_role public.claimable_role,
  -- A rejected or expired claim, once its name and digest were blanked.
  erased_at timestamptz,
  constraint account_claims_decided_check check ((status = 'pendiente') = (decided_at is null)),
  constraint account_claims_pending_check check (status <> 'pendiente' or decided_by is null),
  constraint account_claims_role_check check ((status = 'aprobada') = (decided_role is not null)),
  constraint account_claims_erased_check check (erased_at is null or status in ('rechazada', 'vencida'))
);
-- One pending claim per account.
create unique index account_claims_one_pending_idx on public.account_claims (user_id) where status = 'pendiente';
-- The approver's window: the pending ones of a project, oldest first.
create index account_claims_project_pending_idx on public.account_claims (project_id, created_at, id) where status = 'pendiente';
-- The day's counts of a project, and the expiry.
create index account_claims_project_created_idx on public.account_claims (project_id, created_at);
create index account_claims_pending_created_idx on public.account_claims (created_at) where status = 'pendiente';
-- The daily limit of an account, and the account's last word.
create index account_claims_user_created_idx on public.account_claims (user_id, created_at desc);
create index account_claims_cedula_idx on public.account_claims (cedula_hmac, created_at);
create index account_claims_person_idx on public.account_claims (person_id);
create index account_claims_decided_by_idx on public.account_claims (decided_by);
create index account_claims_consent_idx on public.account_claims (consent_version);
-- What the retention blanks.
create index account_claims_to_erase_idx on public.account_claims (decided_at)
  where erased_at is null and status in ('rechazada', 'vencida');

-- Every decision, as it was taken: who, when, what. Nobody rewrites it.
create table public.claim_decisions (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.account_claims (id),
  decision public.claim_status not null check (decision <> 'pendiente'),
  -- Null for an expiry, and once the account of the one who decided was deleted.
  decided_by uuid references auth.users (id) on delete set null,
  -- What the one who decided was called at that moment: the record outlives her account.
  decided_by_name text check (char_length(decided_by_name) <= 120),
  decided_role public.claimable_role,
  -- In a phone change, the account that lost the link.
  previous_user_id uuid references auth.users (id) on delete set null,
  decided_at timestamptz not null default now(),
  -- Why a rejection was one; only the approver's rejection has it (an expiry or a withdrawal leaves it empty).
  reject_reason public.claim_reject_reason,
  constraint claim_decisions_role_check check ((decision = 'aprobada') = (decided_role is not null)),
  constraint claim_decisions_reason_check check (reject_reason is null or decision = 'rechazada')
);
create index claim_decisions_claim_idx on public.claim_decisions (claim_id);
-- Also the approver's rate: twenty decisions a minute.
create index claim_decisions_decided_by_idx on public.claim_decisions (decided_by, decided_at desc);
create index claim_decisions_previous_user_idx on public.claim_decisions (previous_user_id);

-- Codes of a project that an account tried and that were no project's: five a day per account, so a code is
-- not guessed. Nobody reads them; they are deleted after a week.
create table public.claim_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index claim_attempts_user_created_idx on public.claim_attempts (user_id, created_at desc);
create index claim_attempts_created_idx on public.claim_attempts (created_at);

-- ─── Privileges and policies ─────────────────────────────────────────────────
-- Nobody writes a table: every write goes through a function. Nobody reads a digest: the columns that hold one
-- are left out of the grant, so not even the office reads them by `select`. The one who claims reads nothing of
-- the claims (it would tell her whether the cédula has a phone); the office reads them.

alter table public.claim_settings enable row level security;
alter table public.claim_settings_log enable row level security;
alter table public.people enable row level security;
alter table public.people_events enable row level security;
alter table public.account_consent_versions enable row level security;
alter table public.project_join_codes enable row level security;
alter table public.account_claims enable row level security;
alter table public.claim_decisions enable row level security;
alter table public.claim_attempts enable row level security;

revoke all on public.claim_settings, public.claim_settings_log, public.people, public.people_events, public.account_consent_versions,
  public.project_join_codes, public.account_claims, public.claim_decisions, public.claim_attempts from anon, authenticated;

grant select on public.claim_settings, public.claim_settings_log, public.people_events, public.claim_decisions, public.account_consent_versions
  to authenticated;
grant select (id, full_name, cedula_last4, company, role, user_id, status, created_by, created_at, retired_at, retired_by)
  on public.people to authenticated;
grant select (id, user_id, project_id, solarverso_id, requested_role, kind, cedula_last4, claimed_name, company, person_id,
              consent_version, status, created_at, decided_by, decided_at, decided_role, erased_at)
  on public.account_claims to authenticated;
-- The code itself is not here (only its digest, which nobody reads): who sets it is told it once.
grant select (project_id, rotated_at, rotated_by) on public.project_join_codes to authenticated;

create policy claim_settings_select on public.claim_settings for select to authenticated using (public.is_admin());
create policy claim_settings_log_select on public.claim_settings_log for select to authenticated using (public.is_admin());
create policy people_select on public.people for select to authenticated using (public.is_admin());
create policy people_events_select on public.people_events for select to authenticated using (public.is_admin());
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
    revoke insert, update, delete, truncate on public.claim_decisions, public.people_events, public.claim_settings_log from service_role;
  end if;
end $$;

-- ─── What is never rewritten ─────────────────────────────────────────────────

-- A decision is never changed or deleted. The one thing that happens to it is the database's own: when the account of
-- who decided (or of the account that lost a link) is deleted, that column becomes null.
create function public.claim_decisions_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and (new.decided_by is null or new.decided_by = old.decided_by)
     and (new.previous_user_id is null or new.previous_user_id = old.previous_user_id)
     and (to_jsonb(new) - 'decided_by' - 'previous_user_id') = (to_jsonb(old) - 'decided_by' - 'previous_user_id') then
    return new;
  end if;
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

create function public.people_events_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.actor is null or new.actor = old.actor)
     and (to_jsonb(new) - 'actor') = (to_jsonb(old) - 'actor') then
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

create function public.claim_settings_log_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.changed_by is null or new.changed_by = old.changed_by)
     and (to_jsonb(new) - 'changed_by') = (to_jsonb(old) - 'changed_by') then
    return new;
  end if;
  raise exception 'El registro de cambios de los límites solo se agrega: no se cambia ni se borra.';
end;
$$;

revoke execute on function public.claim_settings_log_append_only() from public, anon, authenticated;

create trigger claim_settings_log_append_only
  before update or delete on public.claim_settings_log
  for each row execute function public.claim_settings_log_append_only();
create trigger claim_settings_log_no_truncate
  before truncate on public.claim_settings_log
  for each statement execute function public.claim_settings_log_append_only();

-- A claim changes in three ways only: once, from pending to decided (the columns of the decision); when the database
-- blanks a rejected or expired one (name, company, digest, project hint, erased_at); and when the account it names is
-- deleted (that column becomes null).
create function public.account_claims_guard() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Los reclamos no se borran.';
  end if;
  if (new.user_id is null or new.user_id = old.user_id) and (new.decided_by is null or new.decided_by = old.decided_by)
     and (v_new - 'user_id' - 'decided_by') = (v_old - 'user_id' - 'decided_by') then
    return new;
  end if;
  if old.status = 'pendiente' and new.status <> 'pendiente'
     and (v_new - 'status' - 'decided_by' - 'decided_at' - 'decided_role') = (v_old - 'status' - 'decided_by' - 'decided_at' - 'decided_role') then
    return new;
  end if;
  if old.erased_at is null and new.erased_at is not null and old.status in ('rechazada', 'vencida') and new.status = old.status
     and (v_new - 'erased_at' - 'claimed_name' - 'company' - 'cedula_hmac' - 'cedula_last4' - 'person_id' - 'solarverso_id')
       = (v_old - 'erased_at' - 'claimed_name' - 'company' - 'cedula_hmac' - 'cedula_last4' - 'person_id' - 'solarverso_id') then
    return new;
  end if;
  raise exception 'Un reclamo solo pasa una vez de pendiente a decidido, y no cambia más.';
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

-- Whether a pending claim is among the first `approver_window` of its project, oldest first: the ones a resident
-- sees. It is not stored: it moves as claims are decided, so nothing is held for good.
create function public.claim_in_window(p_project_id uuid, p_created_at timestamptz, p_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select (select count(*) from public.account_claims c
          where c.project_id = p_project_id and c.status = 'pendiente' and (c.created_at, c.id) < (p_created_at, p_id))
         < (select s.approver_window from public.claim_settings s)
$$;

revoke execute on function public.claim_in_window(uuid, timestamptz, uuid) from public, anon, authenticated;

-- Whether the caller may even see (and so reject) a pending claim: the office all of them; a resident those of her
-- project's window.
create function public.claim_visible_ok(p_project_id uuid, p_created_at timestamptz, p_id uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select case public.jwt_role()
    when 'admin' then true
    when 'residente' then public.is_project_member(p_project_id) and public.claim_in_window(p_project_id, p_created_at, p_id)
    else false
  end
$$;

revoke execute on function public.claim_visible_ok(uuid, timestamptz, uuid) from public, anon, authenticated;

-- Whether the caller may give that role (the one the person will end up with) to that claim: the office the three; a
-- resident only almacenista, on a claim she sees. Everyone else, none. `lider_regional` is not here: the document does
-- not say she approves, and the restrictive reading wins.
create function public.claim_decider_ok(p_project_id uuid, p_role public.claimable_role, p_created_at timestamptz, p_id uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select case public.jwt_role()
    when 'admin' then true
    when 'residente' then p_role = 'almacenista' and public.claim_visible_ok(p_project_id, p_created_at, p_id)
    else false
  end
$$;

revoke execute on function public.claim_decider_ok(uuid, public.claimable_role, timestamptz, uuid) from public, anon, authenticated;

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

-- The digest a code is stored and looked up by.
create function public.join_code_digest(p_salt text, p_code text) returns text
language sql immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_salt || ':' || p_code, 'UTF8')), 'hex')
$$;

revoke execute on function public.join_code_digest(text, text) from public, anon, authenticated;

-- What keeps the queue bounded without a job: the expiry of claims nobody decided, the blanking of rejected and
-- expired ones after the retention, and the deletion of the wrong-code counter after a week. Each does at most a few
-- hundred rows (indexed) and runs from the calls that touch the queue, so nothing waits for a cron.
create function public.claims_maintenance() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.claim_settings;
begin
  select * into s from public.claim_settings;
  -- At most once a minute, by one caller (the others go on): the cost of a call is reading this one row. The gate is
  -- stamped BEFORE the work and outside the protected block, so an upkeep that fails is not tried again by every call.
  if s.maintenance_at > now() - interval '1 minute' or not pg_try_advisory_xact_lock(hashtextextended('claims_maintenance', 0)) then
    return;
  end if;
  update public.claim_settings set maintenance_at = now();

  -- The work is three statements over partial indexes, each limited to 300 rows, so a backlog is cleared over several
  -- minutes. It is never worth the call that triggers it: whatever goes wrong inside is logged and the caller goes on
  -- (the failed pass rolls back whole, and the next minute tries again).
  begin
    with expired as (
      update public.account_claims c
      set status = 'vencida', decided_at = now()
      where c.id in (select x.id from public.account_claims x
                     where x.status = 'pendiente' and x.created_at < now() - make_interval(days => s.pending_days)
                     order by x.created_at limit 300)
        and c.status = 'pendiente'
      returning c.id
    )
    insert into public.claim_decisions (claim_id, decision) select id, 'vencida' from expired;

    update public.account_claims c
    set claimed_name = 'Borrado', company = 'Borrado', cedula_hmac = repeat('0', 64), cedula_last4 = '0000',
        person_id = null, solarverso_id = null, erased_at = now()
    where c.id in (select x.id from public.account_claims x
                   where x.erased_at is null and x.status in ('rechazada', 'vencida')
                     and x.decided_at < now() - make_interval(days => s.retention_days)
                   order by x.decided_at limit 300);

    delete from public.claim_attempts a
    where a.id in (select x.id from public.claim_attempts x where x.created_at < now() - interval '7 days' limit 300);
  exception when others then
    raise warning 'claims_maintenance: % (%)', sqlerrm, sqlstate;
  end;
end;
$$;

revoke execute on function public.claims_maintenance() from public, anon, authenticated;

-- What a phone needs to know BEFORE it makes an anonymous account: whether claims are open and whether the consent
-- text is published (the claim names the latest one). Two booleans, no counts, for anyone: a visitor can ask, so nobody
-- needs a session — and a phone that learns «closed» makes no account that would wait for nothing.
create function public.claim_availability() returns table (claims_open boolean, consent_published boolean)
language sql stable
security definer
set search_path = ''
as $$
  select s.claims_open, exists (select 1 from public.account_consent_versions)
  from public.claim_settings s
$$;

revoke execute on function public.claim_availability() from public;
grant execute on function public.claim_availability() to anon, authenticated;

-- ─── The account's own functions ─────────────────────────────────────────────

-- Where the account stands. `activa` when it has a role of the app (a token's or an approved one); then, from what
-- the database knows about this account alone: its person retired or moved to another phone, a claim waiting, the
-- last one rejected or expired, or nothing yet. This is also how a phone learns it was approved: it asks.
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
     or exists (select 1 from public.claim_decisions d where d.previous_user_id = v_uid) then
    return 'desactivada';
  end if;
  if exists (select 1 from public.account_claims c where c.user_id = v_uid and c.status = 'pendiente') then
    return 'pendiente';
  end if;
  if (select c.status from public.account_claims c where c.user_id = v_uid order by c.created_at desc, c.id limit 1)
     in ('rechazada', 'vencida') then
    return 'rechazada';
  end if;
  return 'sin_reclamar';
end;
$$;

revoke execute on function public.my_account_status() from public, anon;
grant execute on function public.my_account_status() to authenticated;

-- The claim. The server sends the digest of the cédula, never the cédula; the project comes from its code or, when the
-- settings do not require the code, from the id the place chosen in the attendance has in Solarverso (the code wins
-- when both come). It answers an outcome instead of raising for what the phone must be told, so that a wrong code is
-- counted: an error would roll the count back. Whether the cédula exists, or has a phone, is never said: the same
-- lookups, the same insert, the same answer; the cap of claims per digest answers as the cap of the account does.
-- Serialized per account. While the settings say closed, it answers `reclamos_cerrados` to everyone.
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
  s public.claim_settings;
  v_project uuid;
  v_consent text;
  v_person public.people;
  v_mine public.people;
  v_kind public.claim_kind;
  v_role public.claimable_role := p_requested_role;
begin
  if v_uid is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;
  select * into s from public.claim_settings;
  if not s.claims_open then
    return 'reclamos_cerrados';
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

  perform public.claims_maintenance();
  perform pg_advisory_xact_lock(hashtextextended('account_claims:' || v_uid::text, 0));

  if (select count(*) from public.claim_attempts a where a.user_id = v_uid and a.created_at > now() - interval '24 hours') >= 5 then
    return 'demasiados_codigos';
  end if;

  -- The project: by its code (a digest lookup; case, spaces and hyphens are not part of a code: the alphabet has none) or, if the settings allow it, by the place's id. A wrong or missing
  -- code, where it is required, answers like any wrong code and is counted.
  if p_code is not null or s.claim_requires_code then
    select j.project_id into v_project
    from public.project_join_codes j join public.projects p on p.id = j.project_id
    where j.code_sha256 = public.join_code_digest(j.code_salt, upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'))) and p.active;
  else
    select p.id into v_project from public.projects p where p.solarverso_id = p_solarverso_id and p.active;
  end if;
  if v_project is null then
    insert into public.claim_attempts (user_id) values (v_uid);
    return 'obra_desconocida';
  end if;

  select v.version into v_consent from public.account_consent_versions v order by v.published_at desc, v.version desc limit 1;
  if v_consent is null then
    return 'consentimiento_no_publicado';
  end if;
  if p_consent_version <> v_consent then
    return 'consentimiento_desactualizado';
  end if;
  if exists (select 1 from public.account_claims c where c.user_id = v_uid and c.status = 'pendiente') then
    return 'solicitud_pendiente';
  end if;
  -- The limits of THIS account only: nothing another account did can stop her, so nothing here tells her whether
  -- a cédula had activity today.
  if (select count(*) from public.account_claims c where c.user_id = v_uid and c.created_at > now() - interval '24 hours')
       >= s.max_claims_per_account_day
     or (select count(*) from public.account_claims c
         where c.user_id = v_uid and c.cedula_hmac = p_cedula_hmac and c.created_at > now() - interval '24 hours')
        >= s.max_claims_per_digest_account_day then
    return 'demasiadas_solicitudes';
  end if;
  -- The project's queue: what waits and what was approved today. A rejected or expired claim frees its place.
  if (select count(*) from public.account_claims c where c.project_id = v_project and c.status = 'pendiente') >= s.max_pending_per_project
     or (select count(*) from public.account_claims c
         where c.project_id = v_project and c.status in ('pendiente', 'aprobada')
           and c.created_at > now() - interval '24 hours') >= s.max_claims_per_project_day then
    return 'cola_llena';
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

  insert into public.account_claims (
    user_id, project_id, solarverso_id, requested_role, kind, cedula_hmac, cedula_last4, claimed_name, company,
    person_id, consent_version
  ) values (
    v_uid, v_project, case when p_code is not null then null else p_solarverso_id end, v_role, v_kind, p_cedula_hmac,
    p_last4, v_name, v_company, v_person.id, p_consent_version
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

-- The pending claims of the projects of the caller: a resident's, the first of her project's window, oldest first;
-- the office's, all of them, saying which wait beyond the window. Never her own. The name is the one REGISTERED for
-- the person when the cédula is already one (a name typed later is only flagged), the last four digits, and whether
-- the cédula already has a phone — the digest itself never comes out. `effective_role` is what approving would give.
-- A resident sees the registered name and role of a person, and whether the same cédula waits elsewhere, only when
-- that person works at one of HER projects (or the claim is the person's own, a transfer): an accomplice account could
-- otherwise probe cédulas against the whole company. The office sees all of it.
create function public.pending_claims(p_limit integer, p_offset integer)
returns table (
  id uuid,
  claimed_name text,
  name_differs boolean,
  cedula_last4 text,
  company text,
  project_id uuid,
  project_code text,
  project_name text,
  requested_role public.claimable_role,
  effective_role public.claimable_role,
  kind public.claim_kind,
  cedula_linked boolean,
  person_orphaned boolean,
  duplicate_pending boolean,
  held_for_office boolean,
  can_decide boolean,
  -- Why the caller cannot decide it, in words for her screen; null when she can.
  cannot_decide_reason text,
  created_at timestamptz,
  -- How many pending claims the caller may see in all (not only this page); 0 on a page past the end.
  total integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo quien aprueba personas ve las solicitudes.' using errcode = '42501';
  end if;
  perform public.claims_maintenance();

  return query
  with pending as (
    select c.*, row_number() over (partition by c.project_id order by c.created_at, c.id) as pos
    from public.account_claims c
    where c.status = 'pendiente'
  )
  select
    c.id,
    case when v.registered_shown then coalesce(x.full_name, c.claimed_name) else c.claimed_name end,
    v.registered_shown and x.id is not null and x.full_name is distinct from c.claimed_name,
    c.cedula_last4, c.company, c.project_id, p.code, p.name, c.requested_role,
    case when v.registered_shown then coalesce(x.role, c.requested_role) else c.requested_role end,
    c.kind,
    x.user_id is not null,
    x.id is not null and x.user_id is null and x.status = 'activo',
    exists (select 1 from public.account_claims d
            where d.cedula_hmac = c.cedula_hmac and d.status = 'pendiente' and d.id <> c.id and d.user_id is distinct from c.user_id
              and (public.jwt_role() = 'admin' or public.is_project_member(d.project_id))),
    c.pos > (select s.approver_window from public.claim_settings s),
    v.reason is null,
    v.reason,
    c.created_at,
    (count(*) over ())::integer
  from pending c
  join public.projects p on p.id = c.project_id
  left join public.people x on x.cedula_hmac = c.cedula_hmac
  cross join lateral (
    select public.jwt_role() = 'admin'
           or x.user_id = c.user_id
           or exists (select 1 from public.project_assignments a
                      where a.user_id = x.user_id and a.ended_at is null and public.is_project_member(a.project_id)) as registered_shown,
           case
             when public.jwt_role() = 'admin' then null
             when x.id is not null then 'Es una persona ya registrada (otro teléfono, otra obra o sin cuenta): lo resuelve la oficina.'
             when c.requested_role <> 'almacenista' then 'Solo la oficina da el rol de residente o de SST.'
           end as reason
  ) v
  where c.user_id <> auth.uid()
    and (public.jwt_role() = 'admin'
         or (public.is_project_member(c.project_id) and c.pos <= (select s.approver_window from public.claim_settings s)))
  order by c.created_at, c.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$$;

revoke execute on function public.pending_claims(integer, integer) from public, anon;
grant execute on function public.pending_claims(integer, integer) to authenticated;

-- ─── The people an approver can retire ───────────────────────────────────────

-- The people of the caller's project, so that a resident has the id `retire_person` takes: the storekeepers with a
-- place on her own project (exactly the one `retire_person` checks), not herself; the office, every person, retired
-- and orphaned included. `can_retire` says whether she may retire that one (a resident only a storekeeper). Never the
-- digest. Oldest names first, a page at a time.
create function public.people_of_my_project(p_limit integer, p_offset integer)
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
  can_retire boolean
)
language plpgsql stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo quien aprueba personas ve a las personas de la obra.' using errcode = '42501';
  end if;

  return query
  select
    x.id, x.full_name, x.cedula_last4, x.company, x.role, x.status, a.project_id, pr.code, pr.name,
    coalesce(a.assigned_at, x.created_at),
    x.status = 'activo'
  from public.people x
  left join public.project_assignments a on a.user_id = x.user_id and a.ended_at is null
  left join public.projects pr on pr.id = a.project_id
  where public.jwt_role() = 'admin'
     or (x.status = 'activo' and x.role = 'almacenista' and x.user_id is distinct from auth.uid()
         and exists (select 1 from public.project_assignments mine
                     where mine.user_id = auth.uid() and mine.ended_at is null and mine.project_id = a.project_id))
  order by x.full_name, x.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$$;

revoke execute on function public.people_of_my_project(integer, integer) from public, anon;
grant execute on function public.people_of_my_project(integer, integer) to authenticated;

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
  perform public.claims_maintenance();

  select * into v_claim from public.account_claims c where c.id = p_claim_id for update;
  if not found or v_claim.user_id is not distinct from v_uid
     or not public.claim_visible_ok(v_claim.project_id, v_claim.created_at, v_claim.id) then
    raise exception 'No puedes decidir esa solicitud.' using errcode = '42501';
  end if;
  if v_claim.status <> 'pendiente' or v_claim.user_id is null
     or v_claim.created_at < now() - make_interval(days => (select s.pending_days from public.claim_settings s)) then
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
  -- A person who exists keeps her role: a transfer, a phone change or a new account for her moves her, it does not
  -- promote her. A person whose account was deleted is bound to a new one only by the office.
  if v_person.id is not null then
    v_role := v_person.role;
    -- A person who already exists — a new phone, an orphaned person, a move to another project — is the office's:
    -- a resident cannot re-bind or move someone, whichever project she is at, or an accomplice account with a known
    -- cédula would take over a storekeeper of any project.
    if public.jwt_role() <> 'admin' then
      raise exception 'Esa persona ya está registrada. Lo resuelve la oficina.' using errcode = '42501';
    end if;
  end if;

  if not public.claim_decider_ok(v_claim.project_id, v_role, v_claim.created_at, v_claim.id) then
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
  -- The registered name, never a later typed one.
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
  insert into public.claim_decisions (claim_id, decision, decided_by, decided_by_name, decided_role, previous_user_id)
  values (v_claim.id, 'aprobada', v_uid, left(public.author_display_name(), 120), v_role, v_previous);
end;
$$;

revoke execute on function public.approve_claim(uuid, public.claimable_role) from public, anon;
grant execute on function public.approve_claim(uuid, public.claimable_role) to authenticated;

-- «No es de aquí»: whoever sees a claim may reject it (the safe direction). It leaves the account as it was, free
-- to ask again within its daily limit.
create function public.reject_claim(p_claim_id uuid, p_reason public.claim_reject_reason default null) returns void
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
  perform public.claims_maintenance();
  select * into v_claim from public.account_claims c where c.id = p_claim_id for update;
  if not found or v_claim.user_id is not distinct from v_uid
     or not public.claim_visible_ok(v_claim.project_id, v_claim.created_at, v_claim.id) then
    raise exception 'No puedes decidir esa solicitud.' using errcode = '42501';
  end if;
  if v_claim.status <> 'pendiente'
     or v_claim.created_at < now() - make_interval(days => (select s.pending_days from public.claim_settings s)) then
    raise exception 'Esa solicitud ya se decidió.' using errcode = '22023';
  end if;
  perform public.check_decider_rate();

  update public.account_claims set status = 'rechazada', decided_by = v_uid, decided_at = now() where id = v_claim.id;
  insert into public.claim_decisions (claim_id, decision, decided_by, decided_by_name, reject_reason)
  values (v_claim.id, 'rechazada', v_uid, left(public.author_display_name(), 120), p_reason);
end;
$$;

revoke execute on function public.reject_claim(uuid, public.claim_reject_reason) from public, anon;
grant execute on function public.reject_claim(uuid, public.claim_reject_reason) to authenticated;

-- ─── Revoking and erasing ────────────────────────────────────────────────────

-- Retires a person: her role stops applying at once (`jwt_role()` asks for an active person), her assignment ends
-- through the trigger of `people`, and the event is kept. The office retires anyone; a resident, the storekeeper of
-- the project she works on today (that project exactly, not the terrain). A retired person is never approved again.
create function public.retire_person(p_person_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_person public.people;
begin
  if v_uid is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'No puedes retirar a esa persona.' using errcode = '42501';
  end if;
  select * into v_person from public.people p where p.id = p_person_id for update;
  if not found
     or (public.jwt_role() = 'residente' and not (
           v_person.role = 'almacenista' and exists (
             select 1 from public.project_assignments mine
             join public.project_assignments hers on hers.project_id = mine.project_id
             where mine.user_id = v_uid and mine.ended_at is null
               and hers.user_id = v_person.user_id and hers.ended_at is null))) then
    raise exception 'No puedes retirar a esa persona.' using errcode = '42501';
  end if;
  if v_person.status = 'retirado' then
    raise exception 'Esa persona ya está retirada.' using errcode = '22023';
  end if;
  perform public.check_decider_rate();

  update public.people set status = 'retirado', retired_at = now(), retired_by = v_uid where id = v_person.id;
  insert into public.people_events (person_id, event, actor, actor_name)
  values (v_person.id, 'retirada', v_uid, left(public.author_display_name(), 120));
end;
$$;

revoke execute on function public.retire_person(uuid) from public, anon;
grant execute on function public.retire_person(uuid) to authenticated;

-- Undoes a retirement made by mistake: only the office. The role applies again at once; the project does not come
-- back (the office assigns it again), and the event is kept next to the retirement.
create function public.reinstate_person(p_person_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.people;
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina reintegra a una persona.' using errcode = '42501';
  end if;
  select * into v_person from public.people p where p.id = p_person_id for update;
  if not found or v_person.status <> 'retirado' then
    raise exception 'Esa persona no está retirada.' using errcode = '22023';
  end if;
  update public.people set status = 'activo', retired_at = null, retired_by = null where id = v_person.id;
  insert into public.people_events (person_id, event, actor, actor_name)
  values (v_person.id, 'reinstalada', auth.uid(), left(public.author_display_name(), 120));
end;
$$;

revoke execute on function public.reinstate_person(uuid) from public, anon;
grant execute on function public.reinstate_person(uuid) to authenticated;

-- Blanks the name, company and digest of one claim of a stranger (rejected or expired), keeping the row and its
-- decisions: what remains is that it happened, when and who decided. The office, or the operator at the SQL editor
-- (no session at all: `auth.uid()` is null there, and anon and the API's sessions never reach it).
create function public.erase_claim(p_claim_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.claim_status;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Solo la oficina borra solicitudes.' using errcode = '42501';
  end if;
  select c.status into v_status from public.account_claims c where c.id = p_claim_id for update;
  if not found then
    raise exception 'Esa solicitud no existe.' using errcode = '22023';
  end if;
  if v_status not in ('rechazada', 'vencida') then
    raise exception 'Solo se borra una solicitud rechazada o vencida.' using errcode = '22023';
  end if;
  update public.account_claims c
  set claimed_name = 'Borrado', company = 'Borrado', cedula_hmac = repeat('0', 64), cedula_last4 = '0000',
      person_id = null, solarverso_id = null, erased_at = coalesce(c.erased_at, now())
  where c.id = p_claim_id;
end;
$$;

revoke execute on function public.erase_claim(uuid) from public, anon;
grant execute on function public.erase_claim(uuid) to authenticated;

-- Before deleting the account of a stranger in the Supabase dashboard: closes what she had pending and blanks her
-- claims that were not approved (the approved ones belong to a person). Deleting the account is never blocked by these
-- tables: their keys to it become null.
create function public.erase_claims_of(p_user_id uuid) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Solo la oficina borra solicitudes.' using errcode = '42501';
  end if;
  with closed as (
    update public.account_claims c set status = 'rechazada', decided_at = now()
    where c.user_id = p_user_id and c.status = 'pendiente'
    returning c.id
  )
  insert into public.claim_decisions (claim_id, decision, decided_by) select id, 'rechazada', auth.uid() from closed;
  update public.account_claims c
  set claimed_name = 'Borrado', company = 'Borrado', cedula_hmac = repeat('0', 64), cedula_last4 = '0000',
      person_id = null, solarverso_id = null, erased_at = coalesce(c.erased_at, now())
  where c.user_id = p_user_id and c.status in ('rechazada', 'vencida');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function public.erase_claims_of(uuid) from public, anon;
grant execute on function public.erase_claims_of(uuid) to authenticated;

-- ─── The switch and the code of the project ──────────────────────────────────

-- Opens or closes claims, and says whether the project's code is required. Only an admin, through this function (the
-- operator may also update the row at the SQL editor).
create function public.set_claim_settings(p_claims_open boolean, p_claim_requires_code boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina cambia esto.' using errcode = '42501';
  end if;
  if p_claims_open is null or p_claim_requires_code is null then
    raise exception 'Faltan datos.' using errcode = '22023';
  end if;
  insert into public.claim_settings_log (changed_by, changed_by_name, before, after)
  select auth.uid(), left(public.author_display_name(), 120), to_jsonb(s) - 'maintenance_at',
         to_jsonb(s) - 'maintenance_at' || jsonb_build_object('claims_open', p_claims_open, 'claim_requires_code', p_claim_requires_code)
  from public.claim_settings s;
  update public.claim_settings
  set claims_open = p_claims_open, claim_requires_code = p_claim_requires_code, updated_at = now(), updated_by = auth.uid();
end;
$$;

revoke execute on function public.set_claim_settings(boolean, boolean) from public, anon;
grant execute on function public.set_claim_settings(boolean, boolean) to authenticated;

-- Changes the named limits, within sane ranges; only an admin, and every change is kept. The ranges keep a mistake (or
-- an account that was taken) from opening the queue wide or shutting it for good; beyond them, a migration.
-- The bounds of each limit, in one place: `set_claim_limits` checks against them and the office's screen reads them,
-- so the page never keeps a copy that could drift.
create function public.claim_limit_ranges() returns table (limit_name text, min_value integer, max_value integer)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina ve esto.' using errcode = '42501';
  end if;
  return query
  select v.n, v.lo, v.hi from (values
    ('approver_window', 5, 100),
    ('max_pending_per_project', 10, 1000),
    ('max_claims_per_project_day', 10, 500),
    ('max_claims_per_account_day', 1, 10),
    ('max_claims_per_digest_account_day', 1, 10),
    ('pending_days', 3, 60),
    ('retention_days', 7, 365)
  ) as v (n, lo, hi);
end;
$$;

revoke execute on function public.claim_limit_ranges() from public, anon;
grant execute on function public.claim_limit_ranges() to authenticated;

create function public.set_claim_limits(
  p_approver_window integer,
  p_max_pending_per_project integer,
  p_max_claims_per_project_day integer,
  p_max_claims_per_account_day integer,
  p_max_claims_per_digest_account_day integer,
  p_pending_days integer,
  p_retention_days integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo la oficina cambia esto.' using errcode = '42501';
  end if;
  if exists (
    select 1
    from (values
      ('approver_window', p_approver_window),
      ('max_pending_per_project', p_max_pending_per_project),
      ('max_claims_per_project_day', p_max_claims_per_project_day),
      ('max_claims_per_account_day', p_max_claims_per_account_day),
      ('max_claims_per_digest_account_day', p_max_claims_per_digest_account_day),
      ('pending_days', p_pending_days),
      ('retention_days', p_retention_days)
    ) as v (n, val)
    join public.claim_limit_ranges() r on r.limit_name = v.n
    where v.val is null or v.val not between r.min_value and r.max_value
  ) then
    raise exception 'Un límite está fuera de lo razonable.' using errcode = '22023';
  end if;
  insert into public.claim_settings_log (changed_by, changed_by_name, before, after)
  select auth.uid(), left(public.author_display_name(), 120), to_jsonb(s) - 'maintenance_at',
         to_jsonb(s) - 'maintenance_at' || jsonb_build_object(
           'approver_window', p_approver_window, 'max_pending_per_project', p_max_pending_per_project,
           'max_claims_per_project_day', p_max_claims_per_project_day, 'max_claims_per_account_day', p_max_claims_per_account_day,
           'max_claims_per_digest_account_day', p_max_claims_per_digest_account_day, 'pending_days', p_pending_days,
           'retention_days', p_retention_days)
  from public.claim_settings s;
  update public.claim_settings
  set approver_window = p_approver_window, max_pending_per_project = p_max_pending_per_project,
      max_claims_per_project_day = p_max_claims_per_project_day, max_claims_per_account_day = p_max_claims_per_account_day,
      max_claims_per_digest_account_day = p_max_claims_per_digest_account_day, pending_days = p_pending_days,
      retention_days = p_retention_days, updated_at = now(), updated_by = auth.uid();
end;
$$;

revoke execute on function public.set_claim_limits(integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.set_claim_limits(integer, integer, integer, integer, integer, integer, integer) to authenticated;

-- When the code of the caller's project was last set (null if never): the code itself is stored as a digest and
-- cannot be read again.
create function public.join_code_status() returns timestamptz
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo un residente o la oficina ve esto.' using errcode = '42501';
  end if;
  return (select j.rotated_at from public.project_join_codes j
          join public.project_assignments a on a.project_id = j.project_id
          where a.user_id = auth.uid() and a.ended_at is null);
end;
$$;

revoke execute on function public.join_code_status() from public, anon;
grant execute on function public.join_code_status() to authenticated;

-- Sets or rotates the code of a project and returns it, once: the old one stops working at once. A resident does it for
-- the project she works on today; the office for any (`p_project_id`) or, without it, for its own.
create function public.rotate_join_code(p_project_id uuid default null) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_own uuid;
  v_project uuid;
  v_code text;
  v_salt text;
  i integer;
begin
  if auth.uid() is null or public.jwt_role() not in ('admin', 'residente') then
    raise exception 'Solo un residente o la oficina cambia el código de una obra.' using errcode = '42501';
  end if;
  select a.project_id into v_own
  from public.project_assignments a where a.user_id = auth.uid() and a.ended_at is null;
  v_project := coalesce(p_project_id, v_own);
  if v_project is null then
    raise exception 'No tienes una obra asignada.' using errcode = '22023';
  end if;
  if public.jwt_role() = 'residente' and v_project is distinct from v_own then
    raise exception 'Solo cambias el código de tu obra.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = v_project and p.active) then
    raise exception 'La obra no existe o ya no está activa.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('project_join_codes:' || v_project::text, 0));
  for i in 1..10 loop
    begin
      v_code := public.new_join_code();
      -- Never a code another project already has (salts differ, so it is looked up digest by digest).
      continue when exists (select 1 from public.project_join_codes j
                            where j.project_id <> v_project and j.code_sha256 = public.join_code_digest(j.code_salt, v_code));
      v_salt := encode(uuid_send(gen_random_uuid()), 'hex');
      insert into public.project_join_codes (project_id, code_sha256, code_salt, rotated_by)
      values (v_project, public.join_code_digest(v_salt, v_code), v_salt, auth.uid())
      on conflict (project_id) do update
        set code_sha256 = excluded.code_sha256, code_salt = excluded.code_salt, rotated_at = now(), rotated_by = excluded.rotated_by;
      return v_code;
    end;
  end loop;
  raise exception 'No se pudo crear el código. Intenta otra vez.' using errcode = '55000';
end;
$$;

revoke execute on function public.rotate_join_code(uuid) from public, anon;
grant execute on function public.rotate_join_code(uuid) to authenticated;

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
  with people as (
    select a.user_id as person, public.account_name(public.account_meta(u.id, u.raw_app_meta_data), u.email) as name, p.code
    from public.project_assignments a
    join auth.users u on u.id = a.user_id
    join public.projects p on p.id = a.project_id
    where a.ended_at is null
      and p.active
      and not p.is_test
      and public.account_meta(u.id, u.raw_app_meta_data) ->> 'role' in ('residente', 'lider_regional', 'admin')
  ),
  -- Each day and moment someone reported in, on a real project, once.
  sent as (
    select distinct r.author_id as person, r.report_date as day, r.moment
    from public.reports r
    join public.projects p on p.id = r.project_id
    where r.author_id in (select pe.person from people pe)
      and r.report_type = 'obra'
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
