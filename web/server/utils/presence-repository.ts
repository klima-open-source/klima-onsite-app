/**
 * Where the farm entry records are kept: the entries a person's phone sends and the farms it watches. The
 * only file that knows their functions.
 *
 * Every call carries the person's own session: the database takes who she is and her role from it, decides
 * whether she may, and stamps the times. Nothing here names a person, and nothing here receives or sends
 * where a person is: an entry is a fact about a farm, and the fields below are the only ones that travel.
 * Nothing here logs what it sends.
 *
 * Only ONE answer of the database is final for the phone: its own refusal of an account that records no
 * entries. Every other failure, its own 400 included, is this server and the database disagreeing or the
 * database failing (a missing grant, read-only, an answer of another shape): logged, and answered as «try
 * again later», so the phone keeps what it has.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type { PresenceEvent } from '~/features/presence/schemas'
import type { WatchedFarmCatalog } from '~/features/presence/types'
import { createHash } from 'node:crypto'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { PRESENCE_MAX_FARMS } from '~/features/presence/rules'
import { PresenceOutcome } from '~/features/presence/types'
import { apiError } from '~~/server/utils/api-error'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  RECORD_PRESENCE_EVENTS = '/rpc/record_presence_events',
  PRESENCE_FARMS = '/rpc/presence_farms',
}

/** PostgREST's statuses for a refusal: what the functions raise themselves, and what Postgres raises. */
enum Refusal {
  /** `22xxx`: its own (not a batch, more than 50 — which this server refuses first) or any other. */
  INVALID = 400,
  /** `42501`: its own (not a role of the app) or a missing grant. */
  FORBIDDEN = 403,
}

/** The database's own words for the one final refusal. */
const NOT_RECORDED = 'Esta cuenta no registra ingresos.'

const FORBIDDEN_WORDS: [ErrorCode, string] = [
  'FORBIDDEN',
  'Esta cuenta no registra ingresos a las minigranjas.',
]
const SAVE_RETRY = 'No pudimos guardar en este momento. Se reintentará.'
const LOAD_RETRY = 'No pudimos traer las minigranjas en este momento. Se reintentará.'

/** The message the database raised, when it carries one. */
function dbMessageOf(err: FetchError): string | undefined {
  const data: unknown = err.data
  if (typeof data !== 'object' || data === null) return undefined
  const { message } = data as { message?: unknown }
  return typeof message === 'string' ? message : undefined
}

/**
 * Calls a function. Its one final refusal becomes FORBIDDEN; any other 400 or 403 becomes `retryWords`, and
 * both are logged (a tolerated failure skips the transport's log). Anything else goes the transport's way:
 * logged there and answered by status (401, 404, and «try again later» for the rest). Nothing of what was sent
 * is logged.
 */
async function call(
  event: H3Event,
  rpc: Rpc,
  body: Record<string, unknown>,
  retryWords: string,
): Promise<unknown> {
  let refused: [ErrorCode, string] | undefined
  let cause: unknown

  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    tolerate: (err) => {
      const status = err instanceof FetchError ? err.response?.status : undefined
      if (
        !(err instanceof FetchError) ||
        (status !== Refusal.INVALID && status !== Refusal.FORBIDDEN)
      ) {
        return false
      }
      refused =
        status === Refusal.FORBIDDEN && dbMessageOf(err) === NOT_RECORDED
          ? FORBIDDEN_WORDS
          : ['SERVER_ERROR', retryWords]
      cause = err
      return true
    },
  })

  if (refused) {
    // The log names the status and the path, never the body.
    logger.error('presence', cause)
    throw apiError(...refused)
  }
  return answer
}

/** An answer of the shape expected, or «try again later»: one of another shape is never passed on. */
function answerOf<T>(schema: z.ZodType<T>, answer: unknown, retryWords: string): T {
  const parsed = schema.safeParse(answer)
  if (!parsed.success) {
    logger.error('presence', parsed.error)
    throw apiError('SERVER_ERROR', retryWords, parsed.error)
  }
  return parsed.data
}

// ─── The entries ─────────────────────────────────────────────────────────────

/** An entry to store: its time is the corrected one, and `clientOccurredAt` the phone's, when they differ. */
export type PresenceEventToStore = PresenceEvent & { clientOccurredAt: string | null }

const OutcomeRowSchema = z.object({
  ordinal: z.number().int(),
  id: z.guid().nullable(),
  outcome: z.enum(PresenceOutcome),
})

/**
 * Stores the entries in the caller's name and answers each one's outcome, in the order given. An id already
 * stored saves nothing and is an outcome like any other (`repetido`), never an error.
 */
export async function recordPresenceEvents(
  event: H3Event,
  entries: readonly PresenceEventToStore[],
): Promise<PresenceOutcome[]> {
  const answer = await call(
    event,
    Rpc.RECORD_PRESENCE_EVENTS,
    {
      p_events: entries.map((entry) => ({
        id: entry.id,
        projectId: entry.projectId,
        kind: entry.kind,
        occurredAt: entry.occurredAt,
        clientOccurredAt: entry.clientOccurredAt,
        deviceId: entry.deviceId,
        accountId: entry.accountId,
        exitObserved: entry.exitObserved,
        radiusM: entry.radiusM,
        mocked: entry.mocked,
        elapsedMs: entry.elapsedMs,
        bootCount: entry.bootCount,
        autoTime: entry.autoTime,
      })),
    },
    SAVE_RETRY,
  )

  // One row per entry, by its place in the array (from 1): anything else is not this batch's answer.
  const rows = answerOf(
    z
      .array(OutcomeRowSchema)
      .transform((all) => all.toSorted((a, b) => a.ordinal - b.ordinal))
      .refine(
        (sorted) =>
          sorted.length === entries.length &&
          sorted.every((row, index) => row.ordinal === index + 1),
        'record_presence_events answered another batch',
      ),
    answer,
    SAVE_RETRY,
  )
  return rows.map((row) => row.outcome)
}

// ─── The farms the phone watches ─────────────────────────────────────────────

const FarmRowSchema = z.object({
  id: z.guid(),
  code: z.string(),
  name: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  radius_m: z.number().int(),
})

/**
 * Every active farm with a point, in works or in operation, with its radius and, where the caller has a link
 * to it, its name — none for a caller the farm-entry record is not for (`presence_farms()`); and the version
 * of that list (a hash of exactly what is served).
 */
export async function listPresenceFarms(event: H3Event): Promise<WatchedFarmCatalog> {
  const answer = await call(event, Rpc.PRESENCE_FARMS, {}, LOAD_RETRY)
  const farms = answerOf(z.array(FarmRowSchema), answer, LOAD_RETRY).map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    site: { latitude: row.latitude, longitude: row.longitude },
    radiusM: row.radius_m,
  }))

  // A full catalog may be a cut one: the phones would miss the farms past the cap without a word.
  if (farms.length >= PRESENCE_MAX_FARMS) {
    logger.error('presence', new Error(`The farm catalog reached its cap of ${PRESENCE_MAX_FARMS}`))
  }

  return { version: createHash('sha256').update(JSON.stringify(farms)).digest('hex'), farms }
}
