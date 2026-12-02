/**
 * Where O&M visits are kept: opening, readings and closing, and the farm catalog
 * a technician's phone keeps. The only file that knows their functions.
 *
 * Every call carries the technician's own session: the database takes who he is
 * from it, decides whether he may, and stamps the times. The only exceptions are
 * the rows the SERVER derives (a transcript, a review, a failed review): those are
 * written with the reminders robot's session (`token`), because the database refuses
 * them to the technician's own token — otherwise he could plant a transcript or a
 * clean review. The server proves the author with his own token first. Nothing here
 * names a person, and nothing here receives or sends where a person is: a reading is
 * a fact about a farm (`place`), and the fields below are the only ones that travel.
 * Nothing here logs what it sends.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type { VisitExtraction } from '~/features/visits/extraction'
import type { VisitFix, VisitOpenRequest } from '~/features/visits/schemas'
import type { FarmCatalog, VisitFixesOutcome, VisitForReview } from '~/features/visits/types'
import { createHash } from 'node:crypto'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { Region } from '~/features/assignments/types'
import { siteOf } from '~/features/reports/location'
import { MediaKind } from '~/features/reports/types'
import { extractionJson } from '~/features/visits/extraction'
import { hasAudioSignature } from '~/features/visits/media'
import { VisitPoint } from '~/features/visits/points'
import { VisitCloseReason } from '~/features/visits/types'
import { apiError } from '~~/server/utils/api-error'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
import { isStorageDuplicate, isStorageMissing, SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

/** The private bucket of the files of visits: `<visit_id>/<media_id>.<ext>`. */
const VISIT_MEDIA_BUCKET = 'visit-media'

enum Rpc {
  FETCH_VISITABLE_FARMS = '/rpc/fetch_visitable_farms',
  OPEN_VISIT = '/rpc/open_visit',
  RECORD_VISIT_FIXES = '/rpc/record_visit_fixes',
  CLOSE_VISIT = '/rpc/close_visit',
  RECORD_VISIT_MEDIA = '/rpc/record_visit_media',
  SAVE_VISIT_TRANSCRIPT = '/rpc/save_visit_transcript',
  SAVE_VISIT_TEXT = '/rpc/save_visit_text',
  CAN_WRITE_VISIT = '/rpc/can_write_visit',
  VISIT_FOR_PUBLISH = '/rpc/visit_for_publish',
  APPLY_VISIT_REVIEW = '/rpc/apply_visit_review',
  RECORD_VISIT_REVIEW_FAILURE = '/rpc/record_visit_review_failure',
  RECORD_VISIT_POST = '/rpc/record_visit_post',
  RECORD_VISIT_MEDIA_POSTS = '/rpc/record_visit_media_posts',
  VISITS_TO_PUBLISH = '/rpc/visits_to_publish',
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
  MEDIA_FORBIDDEN = 'No puedes agregar archivos a esa visita.',
  MEDIA_INVALID = 'Los datos del archivo no son válidos.',
  TRANSCRIPT_FORBIDDEN = 'Solo el servidor puede agregar una transcripción.',
  TRANSCRIPT_NO_FILE = 'Ese archivo no existe.',
  TRANSCRIPT_NOT_AUDIO = 'Solo un audio tiene transcripción.',
  TEXT_FORBIDDEN = 'No puedes agregar texto a esa visita.',
  TEXT_INVALID = 'El texto no es válido.',
  REVIEW_FORBIDDEN = 'No puedes agregar una revisión a esa visita.',
  REVIEW_SERVER_ONLY = 'Solo el servidor puede agregar una revisión.',
  REVIEW_INVALID = 'Los datos de la revisión no son válidos.',
  VISIT_NOT_READABLE = 'No puedes ver esa visita.',
  POST_SERVER_ONLY = 'Solo el servidor puede registrar una publicación.',
  POST_FORBIDDEN = 'No puedes registrar esa publicación.',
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

/** What the technician is told about the files and the text of his report: nothing of where, nothing of why. */
const MEDIA_FORBIDDEN_WORDS: [ErrorCode, string] = [
  'FORBIDDEN',
  'No se pudo guardar. Solo quien abrió la visita puede agregarle archivos, y hasta 15 días después.',
]

const MEDIA_INVALID_WORDS: [ErrorCode, string] = ['BAD_REQUEST', 'Ese archivo no es válido.']

const MEDIA_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.MEDIA_FORBIDDEN]: MEDIA_FORBIDDEN_WORDS,
  [DbMessage.MEDIA_INVALID]: MEDIA_INVALID_WORDS,
}

const TRANSCRIPT_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.TRANSCRIPT_FORBIDDEN]: ['FORBIDDEN', 'Solo quien abrió la visita puede revisarla.'],
  [DbMessage.TRANSCRIPT_NO_FILE]: ['BAD_REQUEST', 'Datos inválidos.'],
  [DbMessage.TRANSCRIPT_NOT_AUDIO]: ['BAD_REQUEST', 'Datos inválidos.'],
}

const TEXT_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.TEXT_FORBIDDEN]: [
    'FORBIDDEN',
    'No se pudo guardar. Solo quien abrió la visita puede agregarle texto, y hasta 15 días después.',
  ],
  [DbMessage.TEXT_INVALID]: ['BAD_REQUEST', 'El texto no es válido.'],
}

const REVIEW_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.REVIEW_SERVER_ONLY]: ['FORBIDDEN', 'Solo quien abrió la visita puede revisarla.'],
  [DbMessage.REVIEW_FORBIDDEN]: [
    'FORBIDDEN',
    'Solo quien abrió la visita puede revisarla, y hasta 15 días después.',
  ],
  [DbMessage.REVIEW_INVALID]: ['BAD_REQUEST', 'Datos inválidos.'],
  [DbMessage.VISIT_NOT_READABLE]: ['FORBIDDEN', 'Solo quien abrió la visita puede revisarla.'],
}

const POST_REFUSALS: Record<string, [ErrorCode, string]> = {
  [DbMessage.POST_FORBIDDEN]: ['FORBIDDEN', 'Solo quien abrió la visita puede publicarla.'],
}

/**
 * The answer for a refusal the table has no words for. It is not final: a 400 nobody
 * foresaw may be this server and the database disagreeing, so it is retryable (and the
 * phone keeps the visit queued); a 403 stays a refusal. Both are logged.
 */
const RETRY_WORDS: [ErrorCode, string] = ['SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.']

const UNKNOWN_REFUSALS: Record<Refusal, [ErrorCode, string]> = {
  [Refusal.INVALID]: RETRY_WORDS,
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
 * What the database says to a write that only the server may make, when the server made it with a
 * token that is not the robot's: the server's own setup is wrong (a robot without its role, or one
 * of another project). Never the author's doing, so never an answer that blames him.
 */
const ROBOT_ONLY_MESSAGES: readonly DbMessage[] = [
  DbMessage.REVIEW_SERVER_ONLY,
  DbMessage.TRANSCRIPT_FORBIDDEN,
  DbMessage.POST_SERVER_ONLY,
]

/**
 * A write the server makes with the robot's session was refused as not the robot's: the author was
 * already proven, so this is the server's setup and not the technician's. Logged where it is raised
 * (the database's words only, nothing of the visit); what answers is a retryable «unavailable».
 */
export class RobotRefusedError extends Error {
  constructor(rpc: string) {
    super(`The robot's session was refused by ${rpc}: the server's robot account is misconfigured`)
    this.name = 'RobotRefusedError'
  }
}

/**
 * Calls a function that changes something, putting the database's refusals in words
 * of the visit's own: the transport's generic ones talk about reports. What the call
 * answers is returned; a refusal is thrown, and nothing of what was sent is logged.
 * `accessToken` is the robot's for what the server derives: then a refusal as not the
 * robot's is a `RobotRefusedError`.
 */
async function change(
  event: H3Event,
  rpc: Rpc,
  body: Record<string, unknown>,
  refusals: Record<string, [ErrorCode, string]>,
  accessToken?: string,
): Promise<unknown> {
  let refused: [ErrorCode, string] | undefined
  let unforeseen: unknown
  let misconfigured = false

  const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    accessToken,
    tolerate: (err) => {
      const status = err instanceof FetchError ? err.response?.status : undefined
      if (!(err instanceof FetchError) || (status !== Refusal.INVALID && status !== Refusal.FORBIDDEN)) {
        return false
      }
      const message = dbMessageOf(err)
      if (accessToken !== undefined && ROBOT_ONLY_MESSAGES.some((own) => own === message)) {
        misconfigured = true
      } else if (message !== undefined && Object.hasOwn(refusals, message)) {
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
  if (misconfigured) {
    const fault = new RobotRefusedError(rpc)
    logger.error('visits', fault)
    throw fault
  }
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

// ─── The report of the visit ─────────────────────────────────────────────────

/** A photo or voice note ready to store: the photo already without what it says about where it was. */
export interface VisitMediaFile {
  id: string
  kind: MediaKind
  mime: string
  extension: string
  /** The exact bytes to store: a photo already without what it says about where it was. */
  bytes: Uint8Array<ArrayBuffer>
  durationS: number | null
  /** The corrected time it was taken; null when the phone did not say, and the database says now. */
  capturedAt: string | null
  /** What the phone said when it differs from `capturedAt`. */
  clientCapturedAt: string | null
}

/** The refusal of a Storage 403: a real 403, or a 400 whose body says 403. */
function isStorageForbidden(err: unknown): err is FetchError {
  if (!(err instanceof FetchError)) return false
  if (err.response?.status === 403) return true
  const data: unknown = err.data
  return (
    typeof data === 'object' && data !== null && String((data as { statusCode?: unknown }).statusCode) === '403'
  )
}

/**
 * Storage answering that the bucket's row-level security does not let this person write there: the
 * visit is not his, or is older than 15 days. ONLY that refusal is final. A 403 that says something
 * else (an expired or rejected token, a gateway) is not a verdict on the visit: it is retryable.
 */
function isStorageDenied(err: unknown): boolean {
  if (!isStorageForbidden(err)) return false
  const data: unknown = err.data
  const message = typeof data === 'object' && data !== null ? (data as { message?: unknown }).message : undefined
  return typeof message === 'string' && /row-level security/i.test(message)
}

/** What the server measured of what it stores: the hash and the size the record keeps. */
function measured(bytes: Uint8Array): { contentSha256: string; byteSize: number } {
  return { contentSha256: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.length }
}

/**
 * What the server records when the file was already in Storage: the bytes read back from it. A
 * technician can write his visit's folder directly, so a file may be there that this server never
 * stripped, at the path the phone chose for the retry. Equal to what this request carries, it is
 * the upload that finished. Different: a photo is accepted only if it is already clean (stripping
 * it changes nothing), and otherwise refused as invalid and logged by id and sizes; a voice note
 * is recorded as stored, and the difference is logged, but only when what is stored has the signature of audio (otherwise it is
 * refused like the photo). Nothing of what is in a file is logged.
 */
async function acceptedDuplicate(
  event: H3Event,
  storagePath: string,
  file: VisitMediaFile,
): Promise<Uint8Array<ArrayBuffer>> {
  const stored = new Uint8Array(await (await downloadVisitMedia(event, storagePath)).arrayBuffer())
  if (Buffer.from(stored).equals(file.bytes)) return stored

  const sizes = `media ${file.id}, stored ${stored.length} bytes, sent ${file.bytes.length} bytes`
  if (file.kind === MediaKind.PHOTO) {
    const clean = stripPhotoMetadata(stored)
    if (clean === null || !Buffer.from(clean).equals(stored)) {
      logger.error(
        'visits',
        new Error(`Stored photo differs from what the server stores and is not clean (${sizes})`),
      )
      throw apiError(...MEDIA_INVALID_WORDS)
    }
    return stored
  }
  // What is in Storage must BE audio too: a folder anyone of his can write is not what the endpoint checked.
  if (!hasAudioSignature(file.extension, stored)) {
    logger.error('visits', new Error(`Stored audio is not audio (${sizes})`))
    throw apiError(...MEDIA_INVALID_WORDS)
  }
  logger.error('visits', new Error(`Stored audio differs from what was sent (${sizes})`))
  return stored
}

/**
 * Stores a photo or voice note and links it to its visit. Safe to repeat, whatever stopped it
 * before: the file goes first and the row after, so a retry after the file went in and the row
 * did not finds the file in place (never overwritten) and writes the row, which the database
 * writes once. The path is the visit's own folder and the file's own id, so no other visit's
 * folder is ever written, and nothing here has a place for where the phone was. The row keeps the
 * SHA-256 and the size of the exact bytes Storage holds: the ones sent, or — when a file of that
 * id was already there — the ones read back from it.
 */
export async function saveVisitMedia(event: H3Event, visitId: string, file: VisitMediaFile): Promise<void> {
  const storagePath = `${visitId}/${file.id}.${file.extension}`.toLowerCase()

  let duplicate = false
  let denied = false
  let authFault: unknown
  await supabaseRequest(event, SupabaseApi.STORAGE, `/object/${VISIT_MEDIA_BUCKET}/${storagePath}`, {
    method: 'POST',
    body: new Blob([file.bytes], { type: file.mime }),
    headers: { 'Content-Type': file.mime },
    tolerate: (err) => {
      // The retry of an upload that did finish finds the file in place: success, not a conflict.
      if (isStorageDuplicate(err)) {
        duplicate = true
        return true
      }
      if (isStorageDenied(err)) {
        denied = true
        return true
      }
      if (isStorageForbidden(err)) authFault = err
      return authFault !== undefined
    },
  })
  if (denied) throw apiError(...MEDIA_FORBIDDEN_WORDS)
  if (authFault !== undefined) {
    logger.error('visits', authFault)
    throw apiError(...RETRY_WORDS)
  }

  const stored = duplicate ? await acceptedDuplicate(event, storagePath, file) : file.bytes
  await change(
    event,
    Rpc.RECORD_VISIT_MEDIA,
    {
      p_media: {
        id: file.id,
        visitId,
        kind: file.kind,
        storagePath,
        mime: file.mime,
        ...measured(stored),
        durationS: file.durationS,
        capturedAt: file.capturedAt,
        clientCapturedAt: file.clientCapturedAt,
      },
    },
    MEDIA_REFUSALS,
  )
}

export async function downloadVisitMedia(event: H3Event, storagePath: string): Promise<Blob> {
  const file = await supabaseRequest(
    event,
    SupabaseApi.STORAGE,
    `/object/authenticated/${VISIT_MEDIA_BUCKET}/${storagePath}`,
    { responseType: 'blob', tolerate: isStorageMissing },
  )

  // A file that is not there is the same answer whatever way Storage says it: gone, not "try again".
  if (file === null) throw apiError('NOT_FOUND', 'No encontramos lo que buscabas.')
  if (!(file instanceof Blob)) throw apiError('SERVER_ERROR', 'No pudimos leer un archivo adjunto.')
  return file
}

/**
 * Keeps what a voice note says, so it is transcribed (and paid for) once. Written with the robot's
 * `token`: the technician's own is refused, because a transcript is what the SERVER heard.
 */
export async function saveVisitTranscript(
  event: H3Event,
  token: string,
  mediaId: string,
  transcript: string,
): Promise<void> {
  await change(
    event,
    Rpc.SAVE_VISIT_TRANSCRIPT,
    { p_media_id: mediaId, p_transcript: transcript.slice(0, 10_000) },
    TRANSCRIPT_REFUSALS,
    token,
  )
}

/** What the technician typed. Each one is a new text and the last counts; the same id again saves nothing. */
export async function saveVisitText(
  event: H3Event,
  visitId: string,
  text: { id: string; body: string; writtenAt: string | null; clientWrittenAt: string | null },
): Promise<void> {
  await change(
    event,
    Rpc.SAVE_VISIT_TEXT,
    {
      p_visit_id: visitId,
      p_text_id: text.id,
      p_body: text.body,
      p_written_at: text.writtenAt,
      p_client_written_at: text.clientWrittenAt,
    },
    TEXT_REFUSALS,
  )
}

/** Whether the technician may still write to the visit: his own, and under 15 days old. His token. */
export async function canWriteVisit(event: H3Event, visitId: string): Promise<boolean> {
  const answer = await change(event, Rpc.CAN_WRITE_VISIT, { p_visit_id: visitId }, REVIEW_REFUSALS)
  return z.boolean().parse(answer)
}

const ReviewRecordSchema = z.object({
  id: z.guid(),
  createdAt: z.string(),
  failed: z.boolean(),
  extraction: z.record(z.string(), z.unknown()).nullable(),
  covered: z.array(z.enum(VisitPoint)),
  removedItems: z.number().int(),
  reportedTheft: z.boolean(),
})

const VisitForReviewSchema = z.object({
  visit: z.object({
    id: z.guid(),
    projectId: z.guid(),
    openedAt: z.string(),
    technicianName: z.string(),
  }),
  // A reason the code does not know is read as an inferred time (the neutral wording): the visit still posts.
  closing: z.object({ closedAt: z.string(), reason: z.enum(VisitCloseReason).catch(VisitCloseReason.NEXT_VISIT) }).nullable(),
  farm: z.object({
    id: z.guid(),
    code: z.string(),
    name: z.string(),
    discordThreadId: z.string().nullable(),
  }),
  review: ReviewRecordSchema.nullable(),
  goodReview: ReviewRecordSchema.nullable(),
  text: z.object({ id: z.guid(), body: z.string(), writtenAt: z.string(), receivedAt: z.string() }).nullable(),
  textsReceivedAt: z.string().nullable(),
  media: z.array(
    z.object({
      id: z.guid(),
      kind: z.enum(MediaKind),
      storagePath: z.string(),
      mime: z.string(),
      contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
      byteSize: z.number().int(),
      durationS: z.number().nullable(),
      capturedAt: z.string(),
      receivedAt: z.string(),
      transcript: z.string().nullable(),
      transcriptSavedAt: z.string().nullable(),
      postedMessageId: z.string().nullable(),
    }),
  ),
  postedMessageId: z.string().nullable(),
})

/**
 * The closed visits nobody published, for the robot's daily sweep (`token`: the robot's), in the same shape as
 * their author reads them: closed over an hour ago and under 15 days, with no post, on a farm with a thread,
 * oldest first, at most `limit` (1–50).
 */
export async function visitsToPublish(event: H3Event, token: string, limit: number): Promise<VisitForReview[]> {
  const answer = await change(event, Rpc.VISITS_TO_PUBLISH, { p_limit: limit }, {}, token)
  return z
    .array(z.object({ visit_id: z.guid(), payload: z.unknown() }))
    .parse(answer)
    .map((row) => VisitForReviewSchema.parse(row.payload))
}

/** The visit, its files with what they say, its text and its last reviews, for its author (his token proves it). */
export async function findVisitForReview(event: H3Event, visitId: string): Promise<VisitForReview> {
  const answer = await change(event, Rpc.VISIT_FOR_PUBLISH, { p_visit_id: visitId }, REVIEW_REFUSALS)
  return VisitForReviewSchema.parse(answer)
}

/** Adds a review of what Claude made of the report; earlier ones stay. Written with the robot's `token`. */
export async function saveVisitReview(
  event: H3Event,
  token: string,
  visitId: string,
  extraction: VisitExtraction,
  covered: VisitPoint[],
  reviewMs: number,
): Promise<void> {
  await change(
    event,
    Rpc.APPLY_VISIT_REVIEW,
    {
      p_visit_id: visitId,
      p_extraction: extractionJson(extraction),
      p_covered: covered,
      p_review_ms: Math.round(reviewMs),
    },
    REVIEW_REFUSALS,
    token,
  )
}

/**
 * A review that could not finish: counted and timed, and what was saved before is kept. Written with the
 * robot's `token`; the database adds nothing when the visit's last review is a failure of the last 10 minutes.
 */
export async function recordVisitReviewFailure(
  event: H3Event,
  token: string,
  visitId: string,
  reviewMs: number,
): Promise<void> {
  await change(
    event,
    Rpc.RECORD_VISIT_REVIEW_FAILURE,
    { p_visit_id: visitId, p_review_ms: Math.round(reviewMs) },
    REVIEW_REFUSALS,
    token,
  )
}

const MessageIdSchema = z.string().regex(/^[0-9]+$/)

/**
 * Records the message of the farm's thread that carries the visit. The first one recorded stays and is
 * what is answered: a post that was made twice learns which message is the visit's. Written with the
 * robot's `token`, once the author was proven with his own.
 */
export async function recordVisitPost(
  event: H3Event,
  token: string,
  visitId: string,
  messageId: string,
): Promise<string> {
  const answer = await change(
    event,
    Rpc.RECORD_VISIT_POST,
    { p_visit_id: visitId, p_message_id: messageId },
    POST_REFUSALS,
    token,
  )
  return MessageIdSchema.parse(answer)
}

/** Records that these files went out in that message: once each, the first stays. Written with the robot's `token`. */
export async function recordVisitMediaPosts(
  event: H3Event,
  token: string,
  mediaIds: string[],
  messageId: string,
): Promise<void> {
  await change(
    event,
    Rpc.RECORD_VISIT_MEDIA_POSTS,
    { p_media_ids: mediaIds, p_message_id: messageId },
    POST_REFUSALS,
    token,
  )
}
