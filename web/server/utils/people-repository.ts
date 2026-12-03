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
import type { AccessSwitch, PersonOfProject, RegisteredPerson } from '~/features/people/types'
import type { ApiError } from '~~/server/utils/api-error'
import { z } from 'zod'
import {
  ClaimableRole,
  PersonStatus,
  RegisterOutcome,
  SecurityEvent,
} from '~/features/people/types'
import { apiError, tooManyRequestsError } from '~~/server/utils/api-error'
import { databaseRefusal, SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  REGISTER_PERSON = '/rpc/register_person',
  RESET_ACCESS = '/rpc/reset_access',
  PEOPLE_OF_MY_PROJECT = '/rpc/people_of_my_project',
  RETIRE_PERSON = '/rpc/retire_person',
  REINSTATE_PERSON = '/rpc/reinstate_person',
  MOVE_PERSON = '/rpc/move_person',
  SET_CEDULA_ACCESS = '/rpc/set_cedula_access',
}

enum Table {
  ACCESS_SETTINGS = '/access_settings',
  ACCESS_SETTINGS_LOG = '/access_settings_log',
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
  activation_key: z.string().nullable(),
  existing_project_code: z.string().nullable(),
  existing_project_name: z.string().nullable(),
  existing_status: z.enum(PersonStatus).nullable(),
})

interface RegisterInput {
  projectId: string
  /** The HMAC of the cédula's digits, from `cedulaDigest`: never the cédula. */
  cedulaDigest: string
  cedulaLast4: string
  name: string
  company: string
  role: ClaimableRole
}

/**
 * Registers a worker and gives back her one-time key, once. A cédula that already is a person is not registered
 * again: the answer says so, with where she is for the office (and for a resident only when it is her own project).
 */
export async function registerPerson(
  event: H3Event,
  input: RegisterInput,
): Promise<RegisteredPerson> {
  const [row] = z.tuple([RegisteredRowSchema]).parse(
    await call(event, Rpc.REGISTER_PERSON, {
      p_project_id: input.projectId,
      p_cedula_hmac: input.cedulaDigest,
      p_last4: input.cedulaLast4,
      p_name: input.name,
      p_company: input.company,
      p_role: input.role,
    }),
  )
  return {
    outcome: row.outcome,
    personId: row.person_id,
    activationKey: row.activation_key,
    existing:
      row.existing_project_code !== null &&
      row.existing_project_name !== null &&
      row.existing_status !== null
        ? {
            projectCode: row.existing_project_code,
            projectName: row.existing_project_name,
            status: row.existing_status,
          }
        : null,
  }
}

/**
 * Gives a person back her way in: her PIN and any key outstanding stop working, the phone she was bound to loses its
 * role at once, and a new one-time key comes back, once.
 */
export async function resetAccess(event: H3Event, personId: string): Promise<string> {
  return z.string().parse(await call(event, Rpc.RESET_ACCESS, { p_person_id: personId }))
}

// ─── The people of a project ─────────────────────────────────────────────────

const PersonRowSchema = z.object({
  id: z.string(),
  full_name: z.string(),
  cedula_last4: z.string(),
  company: z.string(),
  role: z.enum(ClaimableRole),
  status: z.enum(PersonStatus),
  project_id: z.string(),
  project_code: z.string(),
  project_name: z.string(),
  since: z.string(),
  can_retire: z.boolean(),
  last_security_event: z.enum(SecurityEvent).nullable(),
  last_security_event_at: z.string().nullable(),
})

/**
 * The people of the caller's project — the office's, everyone — a page at a time, so that whoever may retire or reset
 * one has her id, and sees the last thing worth noticing (someone entered on another phone, a lock by failed
 * attempts). The fields are the card's: no digest, only the last four digits of the cédula.
 */
export async function listPeople(event: H3Event, page: number): Promise<Page<PersonOfProject>> {
  const rows = z.array(PersonRowSchema).parse(
    await call(event, Rpc.PEOPLE_OF_MY_PROJECT, {
      // One row more than a page: that row says whether another follows.
      p_limit: PEOPLE_PAGE_SIZE + 1,
      p_offset: (page - 1) * PEOPLE_PAGE_SIZE,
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
      status: row.status,
      project: { id: row.project_id, code: row.project_code, name: row.project_name },
      since: row.since,
      canRetire: row.can_retire,
      lastSecurityEvent: row.last_security_event,
      lastSecurityEventAt: row.last_security_event_at,
    })),
  }
}

/** Ends a person's role. Her project assignment ends with it, in the same statement. */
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

// ─── The kill switch ─────────────────────────────────────────────────────────

const SwitchRowSchema = z.object({ cedula_access_enabled: z.boolean() })
const LastChangeRowSchema = z.object({
  changed_by_name: z.string().nullable(),
  changed_at: z.string(),
})

/** Whether the way in is open and who changed it last: only the office reads them (the tables' own policies). */
export async function loadAccessSwitch(event: H3Event): Promise<AccessSwitch> {
  const [rows, changes] = await Promise.all([
    supabaseRequest(event, SupabaseApi.REST, Table.ACCESS_SETTINGS, {
      query: { select: 'cedula_access_enabled', limit: 1 },
    }),
    supabaseRequest(event, SupabaseApi.REST, Table.ACCESS_SETTINGS_LOG, {
      query: { select: 'changed_by_name,changed_at', order: 'changed_at.desc', limit: 1 },
    }),
  ])
  const [row] = z.tuple([SwitchRowSchema]).parse(rows)
  const [last] = z.array(LastChangeRowSchema).max(1).parse(changes)
  return {
    enabled: row.cedula_access_enabled,
    updatedBy: last?.changed_by_name ?? null,
    updatedAt: last?.changed_at ?? null,
  }
}

export async function setAccessEnabled(event: H3Event, enabled: boolean): Promise<void> {
  await call(event, Rpc.SET_CEDULA_ACCESS, { p_enabled: enabled })
}
