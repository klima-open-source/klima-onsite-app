/**
 * Where «Foto del día» is kept: points, frames and their photos. The only file that knows their tables, functions
 * and column names; rows are parsed on the way in and mapped to the app's own types.
 *
 * Every call carries the person's own session, so the policies of the database decide who reads and who writes.
 * Neither table takes a direct insert: a point and a frame go in through `create_photo_point` and
 * `add_photo_frame`, which check the caller, the project, the folder and that the file is hers. The photos have
 * their own bucket (`photo-day`), whose policies mirror the tables'. What the database refuses on purpose comes
 * back as a typed reason (`PhotoRefusal`) in the payload of the error, so the phone can say it in plain words.
 */
import type { H3Event } from 'h3'
import type { Page } from '~/features/assignments/types'
import type { NewPhotoPoint, PhotoPointEdit } from '~/features/fotograma/schemas'
import type { FramePage, PhotoPoint, TodayPhotoPoints } from '~/features/fotograma/types'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { photoFrameImagePath, PhotoRefusal } from '~/features/fotograma/rules'
import { PhotoFraming } from '~/features/fotograma/types'
import { PHOTO_MIME } from '~/features/reports/media'
import { apiError } from '~~/server/utils/api-error'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
import {
  isStorageDuplicate,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

/** The photos of this feature: their own bucket, with policies that mirror the tables'. */
const PHOTO_BUCKET = 'photo-day'

enum Table {
  POINTS = '/photo_points',
  FRAMES = '/photo_frames',
}

enum Rpc {
  MY_POINTS = '/rpc/my_photo_points',
  CREATE_POINT = '/rpc/create_photo_point',
  ADD_FRAME = '/rpc/add_photo_frame',
  FRAME_IS_MINE = '/rpc/photo_frame_is_mine',
  REOPEN_PUBLICATION = '/rpc/reopen_photo_frame_publication',
  SET_REFERENCE = '/rpc/set_photo_point_reference',
  CLAIM_PUBLICATION = '/rpc/claim_photo_frame_publication',
  RELEASE_PUBLICATION = '/rpc/release_photo_frame_claim',
  MARK_PUBLISHED = '/rpc/mark_photo_frame_published',
}

/** SQLSTATEs the database raises on purpose for a point or a frame. */
enum Sqlstate {
  CHECK = '23514',
  INVALID = '22023',
  UNIQUE = '23505',
  FORBIDDEN = '42501',
}

const NAME_TAKEN = 'Ya hay un punto con ese nombre en esta obra.'
const NOT_ALLOWED = 'No puedes hacer esto en esta obra.'
const INVALID_DATA = 'El servidor no aceptó los datos.'

/** What the function says in `detail`, which is what a person is told: the typed reason of a refusal. */
const REASONS: Record<string, PhotoRefusal> = {
  point_retired: PhotoRefusal.POINT_RETIRED,
  too_old: PhotoRefusal.TOO_OLD,
  time_future: PhotoRefusal.TIME_FUTURE,
  photo_missing: PhotoRefusal.INVALID_PHOTO,
}

// ─── Rows, as the database sends them ────────────────────────────────────────

const TodayRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  name: z.string(),
  hint: z.string().nullable(),
  covered: z.boolean(),
  today: z.string(),
  reference_key: z.string(),
})

const PointRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  name: z.string(),
  hint: z.string().nullable(),
  created_at: z.string(),
  retired_at: z.string().nullable(),
  project: z.object({ code: z.string(), name: z.string() }),
})

const FrameRowSchema = z.object({
  id: z.string(),
  point_id: z.string(),
  taken_on: z.string(),
  taken_at: z.string(),
  taker_name: z.string(),
  framing: z.enum(PhotoFraming),
  first_of_day: z.boolean(),
  published_at: z.string().nullable(),
  late: z.boolean(),
  publish_gave_up_at: z.string().nullable(),
})

const PATH_ONLY = z.array(z.object({ path: z.string() }))

/** The frame as the publisher needs it: what to say, and where the photo is. */
const PublishableRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  taken_at: z.string(),
  taker_name: z.string(),
  first_of_day: z.boolean(),
  published_at: z.string().nullable(),
  publish_gave_up_at: z.string().nullable(),
  storage_path: z.string(),
  point: z.object({ name: z.string() }),
  project: z.object({ discord_thread_id: z.string().nullable() }),
})

export interface PublishableFrame {
  id: string
  projectId: string
  takenAt: string
  takerName: string
  pointName: string
  storagePath: string
  /** Null for a project with no thread. */
  threadId: string | null
  firstOfDay: boolean
  published: boolean
  /** Set aside: no longer retried, and never posted. */
  gaveUp: boolean
}

// ─── Refusals ────────────────────────────────────────────────────────────────

/** The `details` of a PostgREST error: what the function put in `detail`, which is its typed reason. */
function detailOf(err: FetchError): string | undefined {
  const data: unknown = err.data
  if (typeof data !== 'object' || data === null) return undefined
  const { details } = data as { details?: unknown }
  return typeof details === 'string' ? details : undefined
}

/**
 * Runs `request`, turning what the database refused on purpose into a typed refusal: a 400 or 403 with its words
 * and, in the payload, why. A constraint's own words are never shown. Anything else goes the transport's way.
 */
async function refusingInWords<T>(
  request: (tolerate: (err: unknown) => boolean) => Promise<T>,
  words: Partial<Record<Sqlstate, string>> = {},
): Promise<T> {
  let refused: { code: string; message: string; reason: PhotoRefusal | undefined } | null = null
  const result = await request((err) => {
    if (!(err instanceof FetchError)) return false
    const data: unknown = err.data
    if (typeof data !== 'object' || data === null) return false
    const { code, message } = data as { code?: unknown; message?: unknown }
    if (typeof code !== 'string' || typeof message !== 'string') return false
    if (!Object.values<string>(Sqlstate).includes(code)) return false
    refused = { code, message, reason: REASONS[detailOf(err) ?? ''] }
    return true
  })
  if (refused) {
    const { code, message, reason } = refused as {
      code: string
      message: string
      reason: PhotoRefusal | undefined
    }
    if (code === Sqlstate.FORBIDDEN) {
      throw apiError('FORBIDDEN', words[code] ?? NOT_ALLOWED, undefined, { reason: PhotoRefusal.NOT_ALLOWED })
    }
    if (code === Sqlstate.UNIQUE) throw apiError('CONFLICT', words[code] ?? NAME_TAKEN)
    // The functions' own words are written to be shown; a constraint's ("violates check constraint") are not.
    throw apiError('BAD_REQUEST', message.includes('violates') ? INVALID_DATA : message, undefined, reason ? { reason } : undefined)
  }
  return result
}

// ─── Reading ─────────────────────────────────────────────────────────────────

/** What the caller is asked about today, in the obra she is assigned to. */
export async function listTodayPoints(event: H3Event): Promise<TodayPhotoPoints> {
  const rows = z.array(TodayRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Rpc.MY_POINTS, { method: 'POST', body: {} }),
  )
  return {
    today: rows[0]?.today ?? '',
    projectId: rows[0]?.project_id ?? null,
    points: rows.map((row) => ({
      id: row.id,
      name: row.name,
      hint: row.hint,
      covered: row.covered,
      referenceKey: row.reference_key,
    })),
  }
}

const POINT_COLUMNS = 'id,project_id,name,hint,created_at,retired_at,project:projects(code,name)'
const FRAME_COLUMNS =
  'id,point_id,taken_on,taken_at,taker_name,framing,first_of_day,published_at,late,publish_gave_up_at'

/** The points of the obras the caller reads, by obra and age; a page of `limit`. */
export async function listPoints(
  event: H3Event,
  page: { limit: number; offset: number },
): Promise<Page<PhotoPoint>> {
  const rows = z.array(PointRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.POINTS, {
      query: {
        select: POINT_COLUMNS,
        order: 'project_id.asc,created_at.asc,id.asc',
        limit: page.limit + 1,
        offset: page.offset,
      },
    }),
  )
  return {
    items: rows.slice(0, page.limit).map((row) => ({
      id: row.id,
      projectId: row.project_id,
      projectCode: row.project.code,
      projectName: row.project.name,
      name: row.name,
      hint: row.hint,
      createdAt: row.created_at,
      retiredAt: row.retired_at,
    })),
    hasMore: rows.length > page.limit,
  }
}

/**
 * The frames of a point, oldest first, a page after the cursor `after` (the last frame of the page before). The
 * cursor is the capture time and id of the last row READ, not the last one shown: the next page begins right after
 * it, whatever happens to the rows in between, so a page is never read twice and never skipped. The photo of each
 * frame is read from this server, which serves it without metadata.
 */
export async function listFrames(
  event: H3Event,
  pointId: string,
  page: { limit: number; after?: string },
): Promise<FramePage> {
  const query: Record<string, string | number> = {
    select: FRAME_COLUMNS,
    point_id: `eq.${pointId}`,
    order: 'taken_at.asc,id.asc',
    limit: page.limit + 1,
  }
  if (page.after !== undefined) {
    const [takenAt = '', id = ''] = page.after.split('|')
    query.or = `(taken_at.gt."${takenAt}",and(taken_at.eq."${takenAt}",id.gt.${id}))`
  }
  const rows = z.array(FrameRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.FRAMES, { query }),
  )
  const read = rows.slice(0, page.limit)
  const last = read.at(-1)
  return {
    items: read.map((row) => ({
      id: row.id,
      pointId: row.point_id,
      takenOn: row.taken_on,
      takenAt: row.taken_at,
      takerName: row.taker_name,
      framing: row.framing,
      firstOfDay: row.first_of_day,
      publishedAt: row.published_at,
      late: row.late,
      imageUrl: photoFrameImagePath(row.id),
      gaveUp: row.publish_gave_up_at !== null,
    })),
    hasMore: rows.length > page.limit,
    next: last && rows.length > page.limit ? `${last.taken_at}|${last.id}` : null,
  }
}

/** Where a point's reference photo is, or null when the caller does not read the point. */
export async function findReferencePath(event: H3Event, pointId: string): Promise<string | null> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.POINTS, {
    query: { select: 'path:reference_path', id: `eq.${pointId}`, limit: 1 },
  })
  return PATH_ONLY.parse(rows)[0]?.path ?? null
}

/** Where a frame's photo is, or null when the caller does not read the frame. */
export async function findFramePath(event: H3Event, frameId: string): Promise<string | null> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.FRAMES, {
    query: { select: 'path:storage_path', id: `eq.${frameId}`, limit: 1 },
  })
  return PATH_ONLY.parse(rows)[0]?.path ?? null
}

/**
 * A photo of this feature, read with the caller's session — Storage hands it only to whom it is for — and
 * rewritten without metadata before it leaves: whatever was stored, what is served or posted carries none.
 */
export async function downloadPhoto(event: H3Event, storagePath: string): Promise<Blob> {
  const file = await supabaseRequest(
    event,
    SupabaseApi.STORAGE,
    `/object/authenticated/${PHOTO_BUCKET}/${storagePath}`,
    { responseType: 'blob' },
  )
  if (!(file instanceof Blob)) throw apiError('SERVER_ERROR', 'No pudimos leer la foto.')
  const clean = stripPhotoMetadata(new Uint8Array(await file.arrayBuffer()))
  if (clean === null) {
    logger.error('photos', new Error(`Unreadable stored photo (${file.size} bytes, stage egress)`))
    throw apiError('SERVER_ERROR', 'No pudimos leer la foto.')
  }
  return new Blob([clean], { type: PHOTO_MIME })
}

// ─── Writing ─────────────────────────────────────────────────────────────────

async function storePhoto(event: H3Event, path: string, data: Uint8Array<ArrayBuffer>): Promise<void> {
  await supabaseRequest(event, SupabaseApi.STORAGE, `/object/${PHOTO_BUCKET}/${path}`, {
    method: 'POST',
    body: new Blob([data], { type: PHOTO_MIME }),
    headers: { 'Content-Type': PHOTO_MIME },
    // The retry of an upload that did finish finds the file in place: success, and never overwritten.
    tolerate: isStorageDuplicate,
  })
}

/**
 * Removes a photo the database refused, so no file is left without a row. Storage's policy lets a person delete
 * only her own file that no row names, so a retry whose first try did go in loses nothing. Never fails the answer.
 */
async function discardPhoto(event: H3Event, path: string): Promise<void> {
  try {
    await supabaseRequest(event, SupabaseApi.STORAGE, `/object/${PHOTO_BUCKET}/${path}`, { method: 'DELETE' })
  } catch (err) {
    logger.error('photos', err)
  }
}

/**
 * Stores the reference photo and creates the point. Safe to repeat: the same id finds the file and the point
 * there. The photo goes first: the storage policy refuses someone who may not create points there, and the
 * function refuses a point whose photo is not the caller's. An admin creates points too. A refusal removes the file.
 */
export async function createPoint(
  event: H3Event,
  point: NewPhotoPoint,
  photo: Uint8Array<ArrayBuffer>,
): Promise<void> {
  const referencePath = `${point.projectId}/${point.id}/ref-${point.id}.jpg`
  await storePhoto(event, referencePath, photo)
  try {
    await refusingInWords(
      (tolerate) =>
        supabaseRequest(event, SupabaseApi.REST, Rpc.CREATE_POINT, {
          method: 'POST',
          body: {
            p_id: point.id,
            p_project_id: point.projectId,
            p_name: point.name,
            p_hint: point.hint,
            p_reference_path: referencePath,
          },
          tolerate,
        }),
      { [Sqlstate.UNIQUE]: NAME_TAKEN },
    )
  } catch (err) {
    await discardPhoto(event, referencePath)
    throw err
  }
}

/** The project and state of a point the caller reads; null when she does not. */
async function findPoint(event: H3Event, pointId: string) {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.POINTS, {
    query: { select: 'project_id,retired_at', id: `eq.${pointId}`, limit: 1 },
  })
  return z.array(z.object({ project_id: z.string(), retired_at: z.string().nullable() })).parse(rows)[0] ?? null
}

export interface NewFrame {
  id: string
  framing: PhotoFraming
  capturedAt: string
  photo: Uint8Array<ArrayBuffer>
}

/**
 * Stores a frame's photo and the frame. Safe to repeat: the same id of the same person is the same frame, answered
 * as stored before anything about the point is looked at (so a retry survives the point being retired, or the person
 * being moved). Null when it was stored already and the caller can no longer read it. The day, the author and whether it covers its day are the database's decision (a frame sent online
 * counts at the server's time; one that waited, at the phone's). A refusal removes the file.
 */
export async function addFrame(
  event: H3Event,
  pointId: string,
  frame: NewFrame,
): Promise<PublishableFrame | null> {
  // First of all: is it already stored, and mine? Then this is a retry after a lost answer, and the answer is «stored»
  // — whatever happened to the point or to her place on the obra since. Nothing else is asked, nothing is uploaded.
  const stored = await supabaseRequest(event, SupabaseApi.REST, Rpc.FRAME_IS_MINE, {
    method: 'POST',
    body: { p_id: frame.id },
  })
  if (z.boolean().parse(stored)) return findPublishable(event, frame.id)

  const point = await findPoint(event, pointId)
  if (!point) throw apiError('NOT_FOUND', 'No encontramos este punto de foto.', undefined, { reason: PhotoRefusal.NOT_FOUND })
  if (point.retired_at !== null) {
    throw apiError('BAD_REQUEST', 'Este punto de foto ya no está activo.', undefined, { reason: PhotoRefusal.POINT_RETIRED })
  }
  const storagePath = `${point.project_id}/${pointId}/frame-${frame.id}.jpg`
  await storePhoto(event, storagePath, frame.photo)
  try {
    await refusingInWords((tolerate) =>
      supabaseRequest(event, SupabaseApi.REST, Rpc.ADD_FRAME, {
        method: 'POST',
        body: {
          p_id: frame.id,
          p_point_id: pointId,
          p_framing: frame.framing,
          p_taken_at: frame.capturedAt,
          p_storage_path: storagePath,
        },
        tolerate,
      }),
    )
  } catch (err) {
    await discardPhoto(event, storagePath)
    throw err
  }
  const saved = await findPublishable(event, frame.id)
  if (!saved) throw apiError('SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.')
  return saved
}

const PUBLISHABLE_COLUMNS =
  'id,project_id,taken_at,taker_name,first_of_day,published_at,publish_gave_up_at,storage_path,point:photo_points(name),project:projects(discord_thread_id)'

function publishableOf(row: z.infer<typeof PublishableRowSchema>): PublishableFrame {
  return {
    id: row.id,
    projectId: row.project_id,
    takenAt: row.taken_at,
    takerName: row.taker_name,
    pointName: row.point.name,
    storagePath: row.storage_path,
    threadId: row.project.discord_thread_id,
    firstOfDay: row.first_of_day,
    published: row.published_at !== null,
    gaveUp: row.publish_gave_up_at !== null,
  }
}

/** A frame with what posting it needs, or null when the caller does not read it. */
export async function findPublishable(event: H3Event, frameId: string): Promise<PublishableFrame | null> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.FRAMES, {
    query: { select: PUBLISHABLE_COLUMNS, id: `eq.${frameId}`, limit: 1 },
  })
  const row = z.array(PublishableRowSchema).parse(rows)[0]
  return row ? publishableOf(row) : null
}

/**
 * The first frames of days still to post in an obra: the ones tried least first, then the oldest, so a frame that
 * keeps failing cannot hold back the others; one set aside is not here at all.
 */
export async function findUnpublished(
  event: H3Event,
  projectId: string,
  limit: number,
): Promise<PublishableFrame[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.FRAMES, {
    query: {
      select: PUBLISHABLE_COLUMNS,
      project_id: `eq.${projectId}`,
      first_of_day: 'eq.true',
      published_at: 'is.null',
      publish_gave_up_at: 'is.null',
      order: 'publish_attempts.asc,taken_at.asc',
      limit,
    },
  })
  return z.array(PublishableRowSchema).parse(rows).map(publishableOf)
}

/** Claims the right to post a frame: true for exactly one caller at a time (see the function). */
export async function claimPublication(event: H3Event, frameId: string): Promise<boolean> {
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.CLAIM_PUBLICATION, {
    method: 'POST',
    body: { p_frame_id: frameId },
  })
  return z.boolean().parse(answer)
}

/** An admin reopens a frame that was set aside (recorded in the database). */
export async function reopenPublication(event: H3Event, frameId: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.REOPEN_PUBLICATION, {
    method: 'POST',
    body: { p_frame_id: frameId },
  })
}

/** Gives a claim back after a post that failed. */
export async function releasePublication(event: H3Event, frameId: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RELEASE_PUBLICATION, {
    method: 'POST',
    body: { p_frame_id: frameId },
  })
}

export async function markFramePublished(event: H3Event, frameId: string, messageId: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.MARK_PUBLISHED, {
    method: 'POST',
    body: { p_frame_id: frameId, p_message_id: messageId },
  })
}

/** Renames, changes the hint of, or retires a point: the admin's. */
export async function editPoint(event: H3Event, pointId: string, edit: PhotoPointEdit): Promise<void> {
  const changes: Record<string, unknown> = {}
  if (edit.name !== undefined) changes.name = edit.name
  if (edit.hint !== undefined) changes.hint = edit.hint
  if (edit.retired !== undefined) changes.retired_at = edit.retired ? new Date().toISOString() : null

  const rows = await refusingInWords(
    (tolerate) =>
      supabaseRequest(event, SupabaseApi.REST, Table.POINTS, {
        method: 'PATCH',
        query: { id: `eq.${pointId}`, select: 'id' },
        headers: { Prefer: 'return=representation' },
        body: changes,
        tolerate,
      }),
    { [Sqlstate.UNIQUE]: NAME_TAKEN },
  )
  // A policy that does not allow the change, or a point that is not there, changes no row.
  if (!Array.isArray(rows) || rows.length === 0) {
    throw apiError('NOT_FOUND', 'No encontramos este punto de foto.')
  }
}

/** Makes a frame of the point its reference photo; the frames and the old photo stay. */
export async function setReference(event: H3Event, pointId: string, frameId: string): Promise<void> {
  await refusingInWords((tolerate) =>
    supabaseRequest(event, SupabaseApi.REST, Rpc.SET_REFERENCE, {
      method: 'POST',
      body: { p_point_id: pointId, p_frame_id: frameId },
      tolerate,
    }),
  )
}
