/**
 * Where people are kept: every call to the functions that register a worker, give her back her way in, retire,
 * reinstate and move her, list the people of a project and open or close the way in. The only file that knows them.
 *
 * Every call carries the caller's own session, never a service key: the database decides who may do what and nothing
 * here filters on its own authority. What a function raises on purpose is written to be read by the person it is
 * raised to, so the routes pass it on. The one-time keys come back once and are neither kept nor logged.
 */
import type { H3Event } from 'h3'
import type { Page } from '~/features/assignments/types'
import type { AccessSwitch, ImportResult, KeyQuota, PeopleFilter, RegisteredPerson } from '~/features/people/types'
import type { ApiError } from '~~/server/utils/api-error'
import { z } from 'zod'
import {
  AccessEventKind,
  AccessStatus,
  ClaimableRole,
  ImportOutcome,
  LinkOutcome,
  PersonStatus,
  RegisterOutcome,
  UnlinkOutcome,
} from '~/features/people/types'
import { apiError, tooManyRequestsError } from '~~/server/utils/api-error'
import { databaseRefusal, SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  REGISTER_PERSON = '/rpc/register_person',
  REGISTER_PEOPLE_BULK = '/rpc/register_people_bulk',
  RESET_ACCESS = '/rpc/reset_access',
  PEOPLE_OF_MY_PROJECT = '/rpc/people_of_my_project',
  RETIRE_PERSON = '/rpc/retire_person',
  REINSTATE_PERSON = '/rpc/reinstate_person',
  MOVE_PERSON = '/rpc/move_person',
  LINK_PERSON_ACCOUNT = '/rpc/link_person_account',
  ERASE_PERSON = '/rpc/erase_person',
  CHANGE_PERSON_ROLE = '/rpc/change_person_role',
  KEYS_GIVEN_TODAY = '/rpc/keys_given_today',
  UNLINK_PERSON_ACCOUNT = '/rpc/unlink_person_account',
  SET_CEDULA_ACCESS = '/rpc/set_cedula_access',
}

enum Table {
  ACCESS_SETTINGS = '/access_settings',
}

/** The SQLSTATEs the functions raise on purpose (`raise exception … using errcode`). */
enum Sqlstate {
  /** The function refuses this call: not this caller's. */
  FORBIDDEN = '42501',
  /** What was asked cannot be done: retired, already there, out of bounds… */
  INVALID = '22023',
  /** Too many keys asked for today. */
  TOO_MANY = '54000',
}

/** One page of the people list. The database serves 200 at most. */
const PEOPLE_PAGE_SIZE = 50

/** What a function of the people raised on purpose, in the words it was written in. */
function refusalOf(err: unknown): ApiError | undefined {
  const refusal = databaseRefusal(err)
  if (!refusal) return undefined
  switch (refusal.code) {
    case Sqlstate.FORBIDDEN:
      return apiError('FORBIDDEN', refusal.message)
    case Sqlstate.INVALID:
      return apiError('BAD_REQUEST', refusal.message)
    case Sqlstate.TOO_MANY:
      return tooManyRequestsError(refusal.message)
    default:
      return undefined
  }
}

/** Calls a function of the people, its refusals in its own words, and gives back what it answered. */
async function call(event: H3Event, rpc: Rpc, body: Record<string, unknown>): Promise<unknown> {
  let refused: ApiError | undefined

  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    tolerate: (err) => {
      refused = refusalOf(err)
      return refused !== undefined
    },
  })

  if (refused) throw refused
  return answer
}

// ─── Registering ─────────────────────────────────────────────────────────────

const RegisteredRowSchema = z.object({
  outcome: z.enum(RegisterOutcome),
  person_id: z.string().nullable(),
  existing_project_code: z.string().nullable(),
  existing_project_name: z.string().nullable(),
  existing_status: z.enum(PersonStatus).nullable(),
  project_code: z.string().nullable(),
  project_name: z.string().nullable(),
})

interface RegisterInput {
  projectId: string
  /** The HMAC of the cédula's digits, from `cedulaDigest`: never the cédula. */
  cedulaDigest: string
  cedulaLast4: string
  name: string
  company: string
  role: ClaimableRole
  /** The digest of the one-time key the server made (`credentialMac`): the database never sees the key. */
  keyMac: string
  /** Whether the caller is the office: the only one who moves people. */
  callerIsOffice: boolean
}

/** What registering a person answered: the new person with her key, or where a cédula already is (for who may know). */
export type Registration =
  | { registered: { person: RegisteredPerson } }
  | {
      already: { personId: string | null; projectName: string | null; status: PersonStatus | null }
    }

/**
 * Registers a worker, with the digest of her one-time key, and gives back her row as the list will show it (the key
 * itself is the route's: it made it and shows it once). A cédula that already is a person is not registered again: the answer says so, with where she is for the office (and for a
 * resident only when it is her own project).
 */
export async function registerPerson(event: H3Event, input: RegisterInput): Promise<Registration> {
  const [row] = z.tuple([RegisteredRowSchema]).parse(
    await call(event, Rpc.REGISTER_PERSON, {
      p_project_id: input.projectId,
      p_cedula_hmac: input.cedulaDigest,
      p_last4: input.cedulaLast4,
      p_name: input.name,
      p_company: input.company,
      p_role: input.role,
      p_key_mac: input.keyMac,
    }),
  )
  if (row.outcome === RegisterOutcome.ALREADY_REGISTERED) {
    return {
      already: {
        personId: row.person_id,
        projectName: row.existing_project_name,
        status: row.existing_status,
      },
    }
  }
  if (row.person_id === null || row.project_code === null || row.project_name === null) {
    throw new Error('The database registered a person and did not say who or where.')
  }
  return {
    registered: {
      person: {
        id: row.person_id,
        name: input.name,
        cedulaLast4: input.cedulaLast4,
        company: input.company,
        role: input.role,
        status: AccessStatus.REGISTERED,
        project: { id: input.projectId, code: row.project_code, name: row.project_name },
        lastEvent: { kind: AccessEventKind.REGISTERED, at: new Date().toISOString() },
        // She was registered by the caller, who may therefore reset and retire her; only the office moves people.
        canReset: true,
        canRetire: true,
        canReinstate: false,
        canMove: input.callerIsOffice,
        hasLinkedEmail: false,
        linkedEmailMismatch: false,
        deletionRequestedAt: null,
      },
    },
  }
}

const ImportRowSchema = z.object({
  idx: z.number().int(),
  outcome: z.enum(ImportOutcome),
  email_outcome: z.enum(LinkOutcome).nullish(),
})

/** A row of the office's list as the route read it: the digest of the cédula, or null when it is no cédula. */
interface ImportRow {
  cedulaDigest: string | null
  cedulaLast4: string | null
  name: string
  company: string
  role: string
  projectId: string | undefined
  /** The email account the row says she already has, when it says one. */
  email?: string | undefined
}

/**
 * Imports the company's list: every row through the same rules as registering, in status `registrada` and with NO
 * key (keys are given one by one, with `resetAccess`, when they are handed over). One outcome per row, in order,
 * and nothing of the row with it. Only the office: the database says so to anyone else.
 */
export async function registerPeopleBulk(
  event: H3Event,
  rows: ImportRow[],
): Promise<ImportResult[]> {
  const answer = z.array(ImportRowSchema).parse(
    await call(event, Rpc.REGISTER_PEOPLE_BULK, {
      p_rows: rows.map((row) => ({
        cedula_hmac: row.cedulaDigest,
        last4: row.cedulaLast4,
        name: row.name,
        company: row.company,
        role: row.role,
        project_id: row.projectId ?? null,
        email: row.email ?? null,
      })),
    }),
  )
  return answer
    .toSorted((a, b) => a.idx - b.idx)
    .map((row) => ({
      index: row.idx,
      outcome: row.outcome,
      ...(row.email_outcome ? { emailOutcome: row.email_outcome } : {}),
    }))
}

/**
 * Gives a person back her way in: her PIN and any key outstanding stop working, the phone she was bound to loses its
 * role at once, every count of failures against her is cleared, and the digest of a new one-time key (the route made
 * it and shows it once) is the only way in. It also gives the first key to a registered person who never activated.
 */
export async function resetAccess(event: H3Event, personId: string, keyMac: string): Promise<void> {
  await call(event, Rpc.RESET_ACCESS, { p_person_id: personId, p_key_mac: keyMac })
}

// ─── The people of a project ─────────────────────────────────────────────────

/** What the database records that a row can show, and how the screens name it. */
const EVENT_KINDS: Record<string, AccessEventKind> = {
  registrada: AccessEventKind.REGISTERED,
  activada: AccessEventKind.ACTIVATED,
  entro_en_otro_telefono: AccessEventKind.NEW_PHONE,
  bloqueada: AccessEventKind.LOCKED,
  clave_restablecida: AccessEventKind.RESET,
}

const PersonRowSchema = z.object({
  id: z.string(),
  full_name: z.string(),
  cedula_last4: z.string(),
  company: z.string(),
  role: z.enum(ClaimableRole),
  status: z.enum(PersonStatus),
  project_id: z.string().nullable(),
  project_code: z.string().nullable(),
  project_name: z.string().nullable(),
  can_retire: z.boolean(),
  blocked: z.boolean(),
  last_event: z.enum(Object.keys(EVENT_KINDS) as [string, ...string[]]).nullable(),
  last_event_at: z.string().nullable(),
  can_reset: z.boolean(),
  can_reinstate: z.boolean(),
  can_move: z.boolean(),
  has_linked_email: z.boolean(),
  linked_email_mismatch: z.boolean(),
  deletion_requested_at: z.string().nullable(),
})

/** A retired person is retired; one locked out by failed attempts is «bloqueada» until it ends or she is reset. */
function accessStatusOf(status: PersonStatus, blocked: boolean): AccessStatus {
  if (status === PersonStatus.RETIRED) return AccessStatus.RETIRED
  if (blocked) return AccessStatus.BLOCKED
  return status === PersonStatus.REGISTERED ? AccessStatus.REGISTERED : AccessStatus.ACTIVE
}

/**
 * The people of the caller's project — the office's, everyone — a page at a time, so that whoever may reset or
 * retire one has her id, sees where her access stands and the last thing worth reading (someone entered on another
 * phone, a lock by failed attempts), and what the caller may do with her (the database computes it). The fields are
 * the row's: no digest, only the last four digits of the cédula.
 */
export async function listPeople(
  event: H3Event,
  page: number,
  filter: PeopleFilter = {},
): Promise<Page<RegisteredPerson>> {
  const rows = z.array(PersonRowSchema).parse(
    await call(event, Rpc.PEOPLE_OF_MY_PROJECT, {
      // One row more than a page: that row says whether another follows.
      p_limit: PEOPLE_PAGE_SIZE + 1,
      p_offset: (page - 1) * PEOPLE_PAGE_SIZE,
      p_search: filter.q || null,
      p_status: filter.status ?? null,
      p_role: filter.role ?? null,
      p_project: filter.projectId ?? null,
    }),
  )

  return {
    hasMore: rows.length > PEOPLE_PAGE_SIZE,
    items: rows.slice(0, PEOPLE_PAGE_SIZE).map((row) => ({
      id: row.id,
      name: row.full_name,
      cedulaLast4: row.cedula_last4,
      company: row.company,
      role: row.role,
      status: accessStatusOf(row.status, row.blocked),
      // Null for a person imported before anyone said where she works.
      project:
        row.project_id !== null && row.project_code !== null && row.project_name !== null
          ? { id: row.project_id, code: row.project_code, name: row.project_name }
          : null,
      lastEvent:
        row.last_event !== null && row.last_event_at !== null && EVENT_KINDS[row.last_event]
          ? { kind: EVENT_KINDS[row.last_event]!, at: row.last_event_at }
          : null,
      canReset: row.can_reset,
      canRetire: row.can_retire,
      canReinstate: row.can_reinstate,
      canMove: row.can_move,
      hasLinkedEmail: row.has_linked_email,
      linkedEmailMismatch: row.linked_email_mismatch,
      deletionRequestedAt: row.deletion_requested_at,
    })),
  }
}

/** Ends a person's role. Her project assignment ends with it, in the same statement, and so do those of her linked email accounts. */
export async function retirePerson(event: H3Event, personId: string): Promise<void> {
  await call(event, Rpc.RETIRE_PERSON, { p_person_id: personId })
}

/** Gives a retired person her role back (the office); one who never activated needs a new key. */
export async function reinstatePerson(event: H3Event, personId: string): Promise<void> {
  await call(event, Rpc.REINSTATE_PERSON, { p_person_id: personId })
}

/** Moves a person to another project (the office); her phone, if she has one, goes with her. */
export async function movePerson(
  event: H3Event,
  personId: string,
  projectId: string,
): Promise<void> {
  await call(event, Rpc.MOVE_PERSON, { p_person_id: personId, p_project_id: projectId })
}

const LinkOutcomeSchema = z.enum(LinkOutcome)

/**
 * Joins a person to the email account she already has (the office): from then on what that account did is hers too
 * and her phone's history is read next to it. Says what happened: the route turns a failure into its own words.
 */
export async function linkPersonAccount(
  event: H3Event,
  personId: string,
  email: string,
): Promise<LinkOutcome> {
  return LinkOutcomeSchema.parse(await call(event, Rpc.LINK_PERSON_ACCOUNT, { p_person_id: personId, p_email: email }))
}

const UnlinkRowSchema = z.object({ outcome: z.enum(UnlinkOutcome), ended_assignments: z.number().int() })

/**
 * Takes an email account away from a person (the office); once she has activated it needs a reason in writing. It also
 * ends the projects she inherited from that account, and says how many.
 */
export async function unlinkPersonAccount(
  event: H3Event,
  personId: string,
  email: string,
  reason: string | undefined,
): Promise<{ outcome: UnlinkOutcome; endedAssignments: number }> {
  const [row] = z.tuple([UnlinkRowSchema]).parse(
    await call(event, Rpc.UNLINK_PERSON_ACCOUNT, {
      p_person_id: personId,
      p_email: email,
      p_reason: reason ?? null,
    }),
  )
  return { outcome: row.outcome, endedAssignments: row.ended_assignments }
}

/** Erases a person's record (the office): see `erase_person`. */
export async function erasePerson(event: H3Event, personId: string): Promise<void> {
  await call(event, Rpc.ERASE_PERSON, { p_person_id: personId })
}

/** Corrects the role of a person who has not activated yet (the office). */
export async function changePersonRole(event: H3Event, personId: string, role: string): Promise<void> {
  await call(event, Rpc.CHANGE_PERSON_ROLE, { p_person_id: personId, p_role: role })
}

const KeyQuotaSchema = z.object({ used: z.number().int(), cap: z.number().int() })

/** How many keys the caller handed out today, and the cap. */
export async function loadKeyQuota(event: H3Event): Promise<KeyQuota> {
  const [row] = z.tuple([KeyQuotaSchema]).parse(await call(event, Rpc.KEYS_GIVEN_TODAY, {}))
  return row
}

// ─── The kill switch ─────────────────────────────────────────────────────────

const SwitchRowSchema = z.object({ cedula_access_enabled: z.boolean() })

/** Whether the way in is open: only the office reads it (the table's own policy). */
export async function loadAccessSwitch(event: H3Event): Promise<AccessSwitch> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.ACCESS_SETTINGS, {
    query: { select: 'cedula_access_enabled', limit: 1 },
  })
  const [row] = z.tuple([SwitchRowSchema]).parse(rows)
  return { enabled: row.cedula_access_enabled }
}

export async function setAccessEnabled(event: H3Event, enabled: boolean): Promise<void> {
  await call(event, Rpc.SET_CEDULA_ACCESS, { p_enabled: enabled })
}
