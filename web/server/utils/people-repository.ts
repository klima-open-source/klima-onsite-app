/**
 * Where people and their claims are kept: every call to the functions that claim an identity, approve, reject,
 * retire and reinstate a person, put a project's code and set the claims' switches and limits. The only file that
 * knows them.
 *
 * Every call carries the caller's own session, never a service key: the database decides who may do what and
 * nothing here filters on its own authority. What a function raises on purpose is written to be read by the person
 * it is raised to, so the approvers' routes pass it on; the claim does not (see `submitClaim`).
 */
import type { H3Event } from 'h3'
import type { ApiError } from '~~/server/utils/api-error'
import type { Page } from '~/features/assignments/types'
import type { NativePublicConfig } from '~/features/auth/types'
import type {
  ClaimLimits,
  ClaimSettings,
  PendingClaimsPage,
  PersonOfProject,
  RejectReason,
} from '~/features/people/types'
import { z } from 'zod'
import { ClaimableRole, ClaimKind, ClaimOutcome, PersonStatus } from '~/features/people/types'
import { apiError, tooManyRequestsError } from '~~/server/utils/api-error'
import {
  databaseRefusal,
  isMissingFunction,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

enum Rpc {
  CLAIM_ACCOUNT = '/rpc/claim_account',
  PENDING_CLAIMS = '/rpc/pending_claims',
  APPROVE_CLAIM = '/rpc/approve_claim',
  REJECT_CLAIM = '/rpc/reject_claim',
  CANCEL_MY_CLAIM = '/rpc/cancel_my_claim',
  CLAIM_AVAILABILITY = '/rpc/claim_availability',
  PEOPLE_OF_MY_PROJECT = '/rpc/people_of_my_project',
  RETIRE_PERSON = '/rpc/retire_person',
  REINSTATE_PERSON = '/rpc/reinstate_person',
  ROTATE_JOIN_CODE = '/rpc/rotate_join_code',
  JOIN_CODE_STATUS = '/rpc/join_code_status',
  SET_CLAIM_SETTINGS = '/rpc/set_claim_settings',
  SET_CLAIM_LIMITS = '/rpc/set_claim_limits',
  CLAIM_LIMIT_RANGES = '/rpc/claim_limit_ranges',
}

enum Table {
  CLAIM_SETTINGS = '/claim_settings',
  CLAIM_SETTINGS_LOG = '/claim_settings_log',
}

/** The SQLSTATEs the functions raise on purpose (`raise exception … using errcode`). */
enum Sqlstate {
  /** The function refuses this call: not this caller's, or not this claim's. */
  FORBIDDEN = '42501',
  /** What was asked cannot be done: already decided, out of bounds, retired… */
  INVALID = '22023',
  /** An approver deciding too fast. */
  TOO_FAST = '54000',
  /** A code that could not be made; trying again does it. */
  NOT_MADE = '55000',
}

/** One page of the approvers' list. The database serves 200 at most. */
const PEOPLE_PAGE_SIZE = 50

// ─── What the phone is told of its claim ─────────────────────────────────────

/**
 * The same words for everything the database refuses about the SHAPE of a claim (`22023`), whatever it was: a
 * claim that is incomplete and one that names a project the account is already in must not tell apart.
 */
const MESSAGE_CLAIM_INVALID =
  'No pudimos recibir tu solicitud. Revisa tus datos e intenta otra vez.'
const MESSAGE_CLAIM_FORBIDDEN = 'Esta cuenta no puede pedir acceso.'

interface ClaimInput {
  /** The HMAC of the cédula's digits, from `cedulaDigest`: never the cédula. */
  cedulaDigest: string
  cedulaLast4: string
  name: string
  company: string
  role: ClaimableRole
  consentVersion: string
  solarversoId?: number
  code?: string
}

/**
 * Makes the claim and says what became of it. The database answers an outcome — a value, not an error — for what the
 * phone must be told, and the same one whether or not the cédula exists or has a phone. What it RAISES is the
 * account's own business (a role in its token, a claim built wrong): two statuses with one message each, so that
 * no wording says anything about the cédula.
 */
export async function submitClaim(event: H3Event, input: ClaimInput): Promise<ClaimOutcome> {
  let refused: ApiError | undefined

  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.CLAIM_ACCOUNT, {
    method: 'POST',
    body: {
      p_cedula_hmac: input.cedulaDigest,
      p_last4: input.cedulaLast4,
      p_name: input.name,
      p_company: input.company,
      p_consent_version: input.consentVersion,
      p_requested_role: input.role,
      p_solarverso_id: input.solarversoId ?? null,
      p_code: input.code ?? null,
    },
    tolerate: (err) => {
      const state = databaseRefusal(err)?.code
      refused =
        state === Sqlstate.INVALID
          ? apiError('BAD_REQUEST', MESSAGE_CLAIM_INVALID)
          : state === Sqlstate.FORBIDDEN
            ? apiError('FORBIDDEN', MESSAGE_CLAIM_FORBIDDEN)
            : undefined
      return refused !== undefined
    },
  })

  if (refused) throw refused
  return z.enum(ClaimOutcome).parse(answer)
}

const AvailabilityRowSchema = z.object({
  claims_open: z.boolean(),
  consent_published: z.boolean(),
})

/**
 * Whether claims are open and the consent text is published, asked as a visitor: with the project's public key,
 * since no account exists yet (that is the point). A database without the function (the migration is not applied)
 * says closed and unpublished: nothing can be claimed there.
 */
export async function loadClaimAvailability(event: H3Event): Promise<NativePublicConfig> {
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.CLAIM_AVAILABILITY, {
    method: 'POST',
    body: {},
    accessToken: useRuntimeConfig(event).supabaseKey,
    tolerate: isMissingFunction,
  })
  if (answer === null) return { claimsOpen: false, consentPublished: false }

  const [row] = z.tuple([AvailabilityRowSchema]).parse(answer)
  return { claimsOpen: row.claims_open, consentPublished: row.consent_published }
}

// ─── The approvers' side ─────────────────────────────────────────────────────

/** What a function of the approvers raised on purpose, in the words it was written in. */
function refusalOf(err: unknown): ApiError | undefined {
  const refusal = databaseRefusal(err)
  if (!refusal) return undefined
  switch (refusal.code) {
    case Sqlstate.FORBIDDEN:
      return apiError('FORBIDDEN', refusal.message)
    case Sqlstate.INVALID:
      return apiError('BAD_REQUEST', refusal.message)
    case Sqlstate.TOO_FAST:
      return tooManyRequestsError(refusal.message)
    case Sqlstate.NOT_MADE:
      return apiError('SERVER_ERROR', refusal.message)
    default:
      return undefined
  }
}

/** Calls a function of the approvers, its refusals in its own words, and gives back what it answered. */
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

const ClaimRowSchema = z.object({
  id: z.string(),
  claimed_name: z.string(),
  name_differs: z.boolean(),
  cedula_last4: z.string(),
  company: z.string(),
  project_id: z.string(),
  project_code: z.string(),
  project_name: z.string(),
  requested_role: z.enum(ClaimableRole),
  effective_role: z.enum(ClaimableRole),
  kind: z.enum(ClaimKind),
  cedula_linked: z.boolean(),
  person_orphaned: z.boolean(),
  duplicate_pending: z.boolean(),
  held_for_office: z.boolean(),
  can_decide: z.boolean(),
  cannot_decide_reason: z.string().nullable(),
  created_at: z.string(),
  total: z.number().int(),
})

/**
 * The pending claims the caller may see — a resident's the first of her project's window, the office's all —
 * oldest first. The fields are the card's and nothing else: no cédula, no digest.
 */
export async function listPendingClaims(
  event: H3Event,
  page: number,
): Promise<PendingClaimsPage> {
  const rows = z.array(ClaimRowSchema).parse(
    await call(event, Rpc.PENDING_CLAIMS, {
      // One row more than a page: that row says whether another follows.
      p_limit: PEOPLE_PAGE_SIZE + 1,
      p_offset: (page - 1) * PEOPLE_PAGE_SIZE,
    }),
  )

  return {
    hasMore: rows.length > PEOPLE_PAGE_SIZE,
    total: rows[0]?.total ?? 0,
    items: rows.slice(0, PEOPLE_PAGE_SIZE).map((row) => ({
      id: row.id,
      claimedName: row.claimed_name,
      nameDiffers: row.name_differs,
      cedulaLast4: row.cedula_last4,
      company: row.company,
      project: { id: row.project_id, code: row.project_code, name: row.project_name },
      requestedRole: row.requested_role,
      effectiveRole: row.effective_role,
      kind: row.kind,
      cedulaLinked: row.cedula_linked,
      personOrphaned: row.person_orphaned,
      duplicatePending: row.duplicate_pending,
      heldForOffice: row.held_for_office,
      canDecide: row.can_decide,
      cannotDecideReason: row.cannot_decide_reason,
      createdAt: row.created_at,
    })),
  }
}

/** Approves a claim: the person has her role from now on and works on the claim's project. */
export async function approveClaim(
  event: H3Event,
  claimId: string,
  role: ClaimableRole,
): Promise<void> {
  await call(event, Rpc.APPROVE_CLAIM, { p_claim_id: claimId, p_role: role })
}

/** Turns a claim down and keeps why, with the decision, for the office. The claimant never reads it. */
export async function rejectClaim(
  event: H3Event,
  claimId: string,
  reason: RejectReason,
): Promise<void> {
  await call(event, Rpc.REJECT_CLAIM, { p_claim_id: claimId, p_reason: reason })
}

/** «Corregir mis datos»: the caller withdraws her own pending claim (the database looks no further than her own). */
export async function cancelMyClaim(event: H3Event): Promise<void> {
  await call(event, Rpc.CANCEL_MY_CLAIM, {})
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
  since: z.string(),
  can_retire: z.boolean(),
})

/**
 * The people of the caller's project — the office's, everyone — a page at a time, so that a resident has the id
 * `retirePerson` takes. The fields are the card's: no digest, only the last four digits of the cédula.
 */
export async function listPeople(event: H3Event, page: number): Promise<Page<PersonOfProject>> {
  const rows = z.array(PersonRowSchema).parse(
    await call(event, Rpc.PEOPLE_OF_MY_PROJECT, {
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
      project:
        row.project_id !== null && row.project_code !== null && row.project_name !== null
          ? { id: row.project_id, code: row.project_code, name: row.project_name }
          : null,
      since: row.since,
      canRetire: row.can_retire,
    })),
  }
}

/** Ends a person's role. Her project assignment ends with it, in the same statement. */
export async function retirePerson(event: H3Event, personId: string): Promise<void> {
  await call(event, Rpc.RETIRE_PERSON, { p_person_id: personId })
}

/** Gives a retired person her role back; her project does not come back: the office assigns it. */
export async function reinstatePerson(event: H3Event, personId: string): Promise<void> {
  await call(event, Rpc.REINSTATE_PERSON, { p_person_id: personId })
}

/**
 * Puts a new code on a project (the caller's own when none is named) and gives it back. The database keeps only its
 * digest: this answer is the one time anybody sees the code, and it is not kept here either.
 */
export async function rotateJoinCode(event: H3Event, projectId?: string): Promise<string> {
  return z
    .string()
    .parse(await call(event, Rpc.ROTATE_JOIN_CODE, { p_project_id: projectId ?? null }))
}

/** When the caller's project got its code; null when it has none yet or she has no project. */
export async function joinCodeStatus(event: H3Event): Promise<string | null> {
  return z
    .string()
    .nullable()
    .parse(await call(event, Rpc.JOIN_CODE_STATUS, {}))
}

// ─── The office's switches and limits ────────────────────────────────────────

const SettingsRowSchema = z.object({
  claims_open: z.boolean(),
  claim_requires_code: z.boolean(),
  approver_window: z.number(),
  max_pending_per_project: z.number(),
  max_claims_per_project_day: z.number(),
  max_claims_per_account_day: z.number(),
  max_claims_per_digest_account_day: z.number(),
  pending_days: z.number(),
  retention_days: z.number(),
})

/** The column of each limit, in the table and in the ranges the database holds: the one list that maps both. */
const LIMIT_COLUMNS = {
  approverWindow: 'approver_window',
  maxPendingPerProject: 'max_pending_per_project',
  maxClaimsPerProjectDay: 'max_claims_per_project_day',
  maxClaimsPerAccountDay: 'max_claims_per_account_day',
  maxClaimsPerDigestAccountDay: 'max_claims_per_digest_account_day',
  pendingDays: 'pending_days',
  retentionDays: 'retention_days',
} as const satisfies Record<keyof ClaimLimits, string>

const LastChangeRowSchema = z.object({ changed_by_name: z.string().nullable(), changed_at: z.string() })
const RangeRowSchema = z.object({ limit_name: z.string(), min_value: z.number(), max_value: z.number() })

/**
 * The switches, the limits, their bounds and who changed them last — all of it only the office reads (the
 * table's own policy and the function's guard). The bounds come from the database so the screen keeps no copy.
 */
export async function loadClaimSettings(event: H3Event): Promise<ClaimSettings> {
  const [rows, changes, ranges] = await Promise.all([
    supabaseRequest(event, SupabaseApi.REST, Table.CLAIM_SETTINGS, {
      query: { select: Object.keys(SettingsRowSchema.shape).join(','), limit: 1 },
    }),
    supabaseRequest(event, SupabaseApi.REST, Table.CLAIM_SETTINGS_LOG, {
      query: { select: 'changed_by_name,changed_at', order: 'changed_at.desc', limit: 1 },
    }),
    call(event, Rpc.CLAIM_LIMIT_RANGES, {}),
  ])
  const [row] = z.tuple([SettingsRowSchema]).parse(rows)
  const [last] = z.array(LastChangeRowSchema).max(1).parse(changes)
  const bounds = new Map(
    z
      .array(RangeRowSchema)
      .parse(ranges)
      .map((range) => [range.limit_name, { min: range.min_value, max: range.max_value }]),
  )
  const rangeOf = (column: string) => {
    const range = bounds.get(column)
    if (!range) throw new Error(`The database sent no range for ${column}.`)
    return range
  }

  return {
    claimsOpen: row.claims_open,
    claimRequiresCode: row.claim_requires_code,
    limits: {
      approverWindow: row.approver_window,
      maxPendingPerProject: row.max_pending_per_project,
      maxClaimsPerProjectDay: row.max_claims_per_project_day,
      maxClaimsPerAccountDay: row.max_claims_per_account_day,
      maxClaimsPerDigestAccountDay: row.max_claims_per_digest_account_day,
      pendingDays: row.pending_days,
      retentionDays: row.retention_days,
    },
    ranges: {
      approverWindow: rangeOf(LIMIT_COLUMNS.approverWindow),
      maxPendingPerProject: rangeOf(LIMIT_COLUMNS.maxPendingPerProject),
      maxClaimsPerProjectDay: rangeOf(LIMIT_COLUMNS.maxClaimsPerProjectDay),
      maxClaimsPerAccountDay: rangeOf(LIMIT_COLUMNS.maxClaimsPerAccountDay),
      maxClaimsPerDigestAccountDay: rangeOf(LIMIT_COLUMNS.maxClaimsPerDigestAccountDay),
      pendingDays: rangeOf(LIMIT_COLUMNS.pendingDays),
      retentionDays: rangeOf(LIMIT_COLUMNS.retentionDays),
    },
    updatedBy: last?.changed_by_name ?? null,
    updatedAt: last?.changed_at ?? null,
  }
}

export async function setClaimSwitches(
  event: H3Event,
  switches: Pick<ClaimSettings, 'claimsOpen' | 'claimRequiresCode'>,
): Promise<void> {
  await call(event, Rpc.SET_CLAIM_SETTINGS, {
    p_claims_open: switches.claimsOpen,
    p_claim_requires_code: switches.claimRequiresCode,
  })
}

export async function setClaimLimits(event: H3Event, limits: ClaimLimits): Promise<void> {
  await call(event, Rpc.SET_CLAIM_LIMITS, {
    p_approver_window: limits.approverWindow,
    p_max_pending_per_project: limits.maxPendingPerProject,
    p_max_claims_per_project_day: limits.maxClaimsPerProjectDay,
    p_max_claims_per_account_day: limits.maxClaimsPerAccountDay,
    p_max_claims_per_digest_account_day: limits.maxClaimsPerDigestAccountDay,
    p_pending_days: limits.pendingDays,
    p_retention_days: limits.retentionDays,
  })
}
