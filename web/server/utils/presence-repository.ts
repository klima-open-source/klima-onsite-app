/**
 * Where the farm entry records are kept: the entries a person's phone sends and the farms it watches. The
 * only file that knows their functions.
 *
 * Every call carries the person's own session: the database takes who she is and her role from it, decides
 * whether she may, and stamps the times. Nothing here names a person, and nothing here receives or sends
 * where a person is: an entry is a fact about a farm, and the fields below are the only ones that travel.
 * Nothing here logs what it sends.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type { PresenceEvent } from '~/features/presence/schemas'
import type { WatchedFarmCatalog } from '~/features/presence/types'
import { createHash } from 'node:crypto'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { PresenceOutcome } from '~/features/presence/types'
import { apiError } from '~~/server/utils/api-error'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  RECORD_PRESENCE_EVENTS = '/rpc/record_presence_events',
  PRESENCE_FARMS = '/rpc/presence_farms',
}

/** PostgREST's statuses for what these functions raise themselves. */
enum Refusal {
  /** `22023`: not a batch, or more than 50 entries — which this server refuses first. */
  INVALID = 400,
  /** `42501`: not a role of the app — which this server's guard refuses first. */
  FORBIDDEN = 403,
}

/**
 * Both refusals mean this server and the database disagree, so both are logged. A 400 is retryable (the
 * phone keeps the batch until the disagreement is fixed); a 403 is final for that account.
 */
const REFUSALS: Record<Refusal, [ErrorCode, string]> = {
  [Refusal.INVALID]: ['SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.'],
  [Refusal.FORBIDDEN]: ['FORBIDDEN', 'Esta cuenta no registra ingresos a las minigranjas.'],
}

/** The farms the database serves at most (PRESENCE_MAX_FARMS, the API's own cap on rows as well). */
const PRESENCE_MAX_FARMS = 1_000

/**
 * Calls a function, putting the database's refusals in words of the entries: the transport's generic ones
 * talk about reports and projects. A refusal is thrown; nothing of what was sent is logged.
 */
async function call(event: H3Event, rpc: Rpc, body: Record<string, unknown>): Promise<unknown> {
  let refused: [ErrorCode, string] | undefined
  let cause: unknown

  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    tolerate: (err) => {
      const status = err instanceof FetchError ? err.response?.status : undefined
      refused =
        status === Refusal.INVALID || status === Refusal.FORBIDDEN ? REFUSALS[status] : undefined
      cause = err
      return refused !== undefined
    },
  })

  if (refused) {
    // A tolerated failure skips the transport's log; this one names the status and the path, never the body.
    logger.error('presence', cause)
    throw apiError(...refused)
  }
  return answer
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
  const answer = await call(event, Rpc.RECORD_PRESENCE_EVENTS, {
    p_events: entries.map((entry) => ({
      id: entry.id,
      projectId: entry.projectId,
      kind: entry.kind,
      occurredAt: entry.occurredAt,
      clientOccurredAt: entry.clientOccurredAt,
      deviceId: entry.deviceId,
      radiusM: entry.radiusM,
      mocked: entry.mocked,
      elapsedMs: entry.elapsedMs,
      bootCount: entry.bootCount,
      autoTime: entry.autoTime,
    })),
  })

  const rows = z
    .array(OutcomeRowSchema)
    .parse(answer)
    .toSorted((a, b) => a.ordinal - b.ordinal)
  // One row per entry, by its place in the array (from 1): anything else is not this batch's answer.
  if (rows.length !== entries.length || rows.some((row, index) => row.ordinal !== index + 1)) {
    throw new Error('record_presence_events answered another batch')
  }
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
 * to it, its name; and the version of that list (a hash of exactly what is served).
 */
export async function listPresenceFarms(event: H3Event): Promise<WatchedFarmCatalog> {
  const answer = await call(event, Rpc.PRESENCE_FARMS, {})
  const farms = z
    .array(FarmRowSchema)
    .parse(answer)
    .map((row) => ({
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
