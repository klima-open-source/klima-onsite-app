/**
 * Where O&M visits are kept: opening, readings and closing, and the farm catalog
 * a technician's phone keeps. The only file that knows their functions.
 *
 * Every call carries the technician's own session: the database takes who he is
 * from it, decides whether he may, and stamps the times. Nothing here names a
 * person, and nothing here receives or sends where a person is: a reading is a
 * fact about a farm (`place`), and the fields below are the only ones that travel.
 * Nothing here logs what it sends.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type { VisitFix, VisitOpenRequest } from '~/features/visits/schemas'
import type { FarmCatalog, VisitFixesOutcome } from '~/features/visits/types'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { Region } from '~/features/assignments/types'
import { siteOf } from '~/features/reports/location'
import { apiError } from '~~/server/utils/api-error'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  FETCH_VISITABLE_FARMS = '/rpc/fetch_visitable_farms',
  OPEN_VISIT = '/rpc/open_visit',
  RECORD_VISIT_FIXES = '/rpc/record_visit_fixes',
  CLOSE_VISIT = '/rpc/close_visit',
}

/** PostgREST's statuses for what these functions raise themselves. */
enum Refusal {
  /** `22023`: the data, the farm or the age of the visit cannot be taken. */
  INVALID = 400,
  /** `42501`: the caller may not (not a technician, no terms, not the author). */
  FORBIDDEN = 403,
}

/** What the database says when it refuses: its own words, the key to the answer we give instead. */
enum DbMessage {
  NOT_TECHNICIAN = 'No eres técnico de O&M.',
  TERMS_MISSING = 'Falta aceptar los términos.',
  VISIT_TAKEN = 'No puedes abrir visitas.',
  BAD_VISIT = 'Los datos de la visita no son válidos.',
  VISIT_EXISTS_ELSEWHERE = 'Esa visita ya existe con otros datos.',
  VISIT_TOO_OLD = 'Esa visita es demasiado antigua.',
  FARM_NOT_VISITABLE = 'Esa granja no existe o no se puede visitar.',
  CLOSE_FORBIDDEN = 'No puedes cerrar esa visita.',
  CLOSE_TOO_OLD = 'Esa visita ya no admite cierre.',
  FIXES_FORBIDDEN = 'No puedes agregar lecturas a esa visita.',
  FIXES_TOO_MANY = 'Se esperaban hasta 50 lecturas.',
}

/** What the technician is told instead. Nothing of it names a place, a distance or a report. */
const OPEN_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.NOT_TECHNICIAN]: ['FORBIDDEN', 'Esta cuenta no es de técnico de O&M.'],
  [DbMessage.TERMS_MISSING]: ['FORBIDDEN', 'Acepta los términos para abrir visitas.'],
  [DbMessage.VISIT_TAKEN]: ['FORBIDDEN', 'No puedes abrir esa visita.'],
  [DbMessage.BAD_VISIT]: ['BAD_REQUEST', 'Los datos de la visita no son válidos.'],
  [DbMessage.VISIT_EXISTS_ELSEWHERE]: ['BAD_REQUEST', 'Esa visita ya se registró en otra granja.'],
  [DbMessage.VISIT_TOO_OLD]: [
    'BAD_REQUEST',
    'Esa visita tiene más de 15 días y ya no se puede registrar.',
  ],
  [DbMessage.FARM_NOT_VISITABLE]: ['BAD_REQUEST', 'Esa granja no existe o no se puede visitar.'],
}

const CATALOG_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.NOT_TECHNICIAN]: ['FORBIDDEN', 'Esta cuenta no es de técnico de O&M.'],
}

const CLOSE_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.CLOSE_FORBIDDEN]: ['FORBIDDEN', 'Solo quien abrió la visita puede cerrarla.'],
  [DbMessage.CLOSE_TOO_OLD]: [
    'BAD_REQUEST',
    'Esa visita tiene más de 15 días y ya no admite cierre.',
  ],
}

const FIXES_REFUSALS: Record<string, [ErrorCode, string]> = {
  // Nothing here says what the data is: the screen of a technician never hints at monitoring.
  [DbMessage.FIXES_FORBIDDEN]: [
    'FORBIDDEN',
    'No se pudo guardar. Solo quien abrió la visita puede agregarle datos, y hasta 15 días después.',
  ],
  [DbMessage.FIXES_TOO_MANY]: ['BAD_REQUEST', 'Datos inválidos.'],
}

/**
 * The answer for a refusal the table has no words for. It is not final: a 400 nobody
 * foresaw may be this server and the database disagreeing, so it is retryable (and the
 * phone keeps the visit queued); a 403 stays a refusal. Both are logged.
 */
const UNKNOWN_REFUSALS: Record<Refusal, [ErrorCode, string]> = {
  [Refusal.INVALID]: ['SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.'],
  [Refusal.FORBIDDEN]: ['FORBIDDEN', 'No puedes hacer eso con esta visita.'],
}

/** The message the database raised, when it is a refusal of its own and carries one. */
function dbMessageOf(err: FetchError): string | undefined {
  const data: unknown = err.data
  if (typeof data !== 'object' || data === null) return undefined
  const { message } = data as { message?: unknown }
  return typeof message === 'string' ? message : undefined
}

/**
 * Calls a function that changes something, putting the database's refusals in words
 * of the visit's own: the transport's generic ones talk about reports. What the call
 * answers is returned; a refusal is thrown, and nothing of what was sent is logged.
 */
async function change(
  event: H3Event,
  rpc: Rpc,
  body: Record<string, unknown>,
  refusals: Record<string, [ErrorCode, string]>,
): Promise<unknown> {
  let refused: [ErrorCode, string] | undefined
  let unforeseen: unknown

  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    tolerate: (err) => {
      const status = err instanceof FetchError ? err.response?.status : undefined
      if (!(err instanceof FetchError) || (status !== Refusal.INVALID && status !== Refusal.FORBIDDEN)) {
        return false
      }
      const message = dbMessageOf(err)
      if (message !== undefined && Object.hasOwn(refusals, message)) {
        refused = refusals[message]
      } else {
        refused = UNKNOWN_REFUSALS[status]
        unforeseen = err
      }
      return true
    },
  })

  // The log's own words name the status and the path, never what was sent.
  if (unforeseen !== undefined) logger.error('visits', unforeseen)
  if (refused) throw apiError(...refused)
  return answer
}

// ─── The catalog ─────────────────────────────────────────────────────────────

const FarmRowSchema = z.object({
  id: z.guid(),
  code: z.string(),
  name: z.string(),
  region: z.enum(Region).nullable(),
  in_operation: z.boolean(),
  under_construction: z.boolean(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  radius_m: z.number().int(),
  in_my_regions: z.boolean(),
})

const CatalogRowSchema = z.object({
  catalog_hash: z.string().regex(/^[0-9a-f]{64}$/),
  farms: z.array(FarmRowSchema),
})

/**
 * The farms a technician may visit, with their points and radii, and the version of
 * that catalog (a hash of exactly what is served). The database records the download
 * in the same statement, so that a `fuera` that came from an old catalog can be
 * explained; what is logged is what is served.
 */
export async function listVisitableFarms(event: H3Event): Promise<FarmCatalog> {
  const rows = await change(event, Rpc.FETCH_VISITABLE_FARMS, {}, CATALOG_REFUSALS)
  const [row] = z.tuple([CatalogRowSchema]).parse(rows)

  return {
    version: row.catalog_hash,
    farms: row.farms.map((farm) => ({
      id: farm.id,
      code: farm.code,
      name: farm.name,
      region: farm.region,
      inOperation: farm.in_operation,
      underConstruction: farm.under_construction,
      site: siteOf(farm.latitude, farm.longitude),
      radiusM: farm.radius_m,
      inMyRegions: farm.in_my_regions,
    })),
  }
}

// ─── The visit ───────────────────────────────────────────────────────────────

/** What `open_visit` is given: `openedAt` is the corrected time, `clientOpenedAt` the phone's, when they differ. */
type VisitOpening = Omit<VisitOpenRequest, 'clientNow'> & { clientOpenedAt: string | null }

/** Opens a visit. The same id again saves nothing and answers the same: the phone may retry. */
export async function openVisit(event: H3Event, visit: VisitOpening): Promise<void> {
  await change(
    event,
    Rpc.OPEN_VISIT,
    {
      p_visit: {
        id: visit.id,
        projectId: visit.projectId,
        openedAt: visit.openedAt,
        clientOpenedAt: visit.clientOpenedAt,
        platform: visit.platform,
        appVersion: visit.appVersion ?? null,
        deviceId: visit.deviceId ?? null,
      },
    },
    OPEN_REFUSALS,
  )
}

/** A reading to store: its time is the corrected one, and `clientCapturedAt` the phone's, when they differ. */
export type VisitFixToStore = VisitFix & { clientCapturedAt: string | null }

const FixesOutcomeSchema = z.object({
  stored: z.number().int(),
  dropped: z.number().int(),
  unknown_farms: z.number().int(),
})

/** Stores what the phone says about where it is. An id that is already there saves nothing and is not an error. */
export async function recordVisitFixes(
  event: H3Event,
  visitId: string,
  fixes: VisitFixToStore[],
): Promise<VisitFixesOutcome> {
  const answer = await change(
    event,
    Rpc.RECORD_VISIT_FIXES,
    {
      p_visit_id: visitId,
      p_fixes: fixes.map((fix) => ({
        id: fix.id,
        kind: fix.kind,
        status: fix.status,
        capturedAt: fix.capturedAt,
        clientCapturedAt: fix.clientCapturedAt,
        place: fix.place,
        otherProjectId: fix.otherProjectId,
        radiusM: fix.radiusM,
        mocked: fix.mocked,
        elapsedMs: fix.elapsedMs,
        bootCount: fix.bootCount,
        autoTime: fix.autoTime,
      })),
    },
    FIXES_REFUSALS,
  )
  const [row] = z.tuple([FixesOutcomeSchema]).parse(answer)
  return { stored: row.stored, dropped: row.dropped, unknownFarms: row.unknown_farms }
}

/** Closes the visit once; closing again does nothing. The time is the corrected one, and the phone's goes beside it. */
export async function closeVisit(
  event: H3Event,
  visitId: string,
  closedAt: string | null,
  clientClosedAt: string | null,
): Promise<void> {
  await change(
    event,
    Rpc.CLOSE_VISIT,
    { p_visit_id: visitId, p_closed_at: closedAt, p_client_closed_at: clientClosedAt },
    CLOSE_REFUSALS,
  )
}
