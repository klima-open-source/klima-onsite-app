/**
 * Where «Foto del día» is kept: points, frames and their photos. The only file that knows their tables, functions
 * and column names; rows are parsed on the way in and mapped to the app's own types.
 *
 * Every call carries the person's own session, so the policies of the database decide who reads and who writes.
 * The photos go in the reports' bucket (`report-media`), in the folder of their project, as the reports' own
 * files do — the same policies say who may put one there and who may read it. What the database refuses on
 * purpose (a fourth point, a retired point, an hour that cannot be) comes back as a 400 with its own words.
 */
import type { H3Event } from 'h3'
import type { Page } from '~/features/assignments/types'
import type { NewPhotoPoint, PhotoPointEdit } from '~/features/fotograma/schemas'
import type { PhotoPoint, TodayPhotoPoints } from '~/features/fotograma/types'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { PhotoFraming } from '~/features/fotograma/types'
import { apiError } from '~~/server/utils/api-error'
import { downloadReportMedia } from '~~/server/utils/reports-repository'
import {
  databaseRefusal,
  isStorageDuplicate,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

/** The reports' bucket: its policies already say who may write and read a project's folder. */
const PHOTO_BUCKET = 'report-media'
const PHOTO_MIME = 'image/jpeg'

enum Table {
  POINTS = '/photo_points',
  FRAMES = '/photo_frames',
}

enum Rpc {
  MY_POINTS = '/rpc/my_photo_points',
  SET_REFERENCE = '/rpc/set_photo_point_reference',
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

// ─── Rows, as the database sends them ────────────────────────────────────────

const TodayRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  name: z.string(),
  hint: z.string().nullable(),
  covered: z.boolean(),
  today: z.string(),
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
}

// ─── Refusals ────────────────────────────────────────────────────────────────

/** Runs `request`, turning what the database refused on purpose into a 400 or 403 with its own words. */
async function refusingInWords<T>(
  request: (tolerate: (err: unknown) => boolean) => Promise<T>,
  words: Partial<Record<Sqlstate, string>> = {},
): Promise<T> {
  let refused: { code: string; message: string } | null = null
  const result = await request((err) => {
    if (!(err instanceof FetchError)) return false
    const refusal = databaseRefusal(err)
    if (!refusal || !Object.values<string>(Sqlstate).includes(refusal.code)) return false
    refused = refusal
    return true
  })
  if (refused) {
    const { code, message } = refused as { code: string; message: string }
    if (code === Sqlstate.FORBIDDEN) throw apiError('FORBIDDEN', words[code] ?? NOT_ALLOWED)
    if (code === Sqlstate.UNIQUE) throw apiError('CONFLICT', words[code] ?? NAME_TAKEN)
    // The functions' own words are written to be shown; a constraint's ("violates check constraint") are not.
    throw apiError('BAD_REQUEST', message.includes('violates') ? INVALID_DATA : message)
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
    points: rows.map((row) => ({ id: row.id, name: row.name, hint: row.hint, covered: row.covered })),
  }
}

const POINT_COLUMNS = 'id,project_id,name,hint,created_at,retired_at,project:projects(code,name)'
const FRAME_COLUMNS = 'id,point_id,taken_on,taken_at,taker_name,framing,first_of_day,published_at'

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

/** The frames of a point, oldest first; a page of `limit`. */
export async function listFrames(
  event: H3Event,
  pointId: string,
  page: { limit: number; offset: number },
) {
  const rows = z.array(FrameRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.FRAMES, {
      query: {
        select: FRAME_COLUMNS,
        point_id: `eq.${pointId}`,
        order: 'taken_at.asc,id.asc',
        limit: page.limit + 1,
        offset: page.offset,
      },
    }),
  )
  return {
    items: rows.slice(0, page.limit).map((row) => ({
      id: row.id,
      pointId: row.point_id,
      takenOn: row.taken_on,
      takenAt: row.taken_at,
      takerName: row.taker_name,
      framing: row.framing,
      firstOfDay: row.first_of_day,
      publishedAt: row.published_at,
    })),
    hasMore: rows.length > page.limit,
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

/** A photo of this feature, read with the caller's session: Storage hands it only to whom it is for. */
export async function downloadPhoto(event: H3Event, storagePath: string): Promise<Blob> {
  return downloadReportMedia(event, storagePath)
}

// ─── Writing ─────────────────────────────────────────────────────────────────

function pointFolder(projectId: string, pointId: string): string {
  return `${projectId}/photo-points/${pointId}`
}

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
 * Stores the reference photo and creates the point. Safe to repeat: the same id finds the file and the row there.
 * The photo goes first: the storage policy already refuses someone who does not work on the obra.
 */
export async function createPoint(
  event: H3Event,
  point: NewPhotoPoint,
  photo: Uint8Array<ArrayBuffer>,
): Promise<void> {
  const referencePath = `${pointFolder(point.projectId, point.id)}/reference-${point.id}.jpg`
  await storePhoto(event, referencePath, photo)
  await refusingInWords(
    (tolerate) =>
      supabaseRequest(event, SupabaseApi.REST, Table.POINTS, {
        method: 'POST',
        query: { on_conflict: 'id' },
        headers: { Prefer: 'resolution=ignore-duplicates' },
        body: {
          id: point.id,
          project_id: point.projectId,
          name: point.name,
          hint: point.hint,
          reference_path: referencePath,
        },
        tolerate,
      }),
    { [Sqlstate.UNIQUE]: NAME_TAKEN },
  )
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
 * Stores a frame's photo and the frame. Safe to repeat: the same id is the same frame. The day, the author and
 * whether it covers its day are the database's decision, not this call's.
 */
export async function addFrame(event: H3Event, pointId: string, frame: NewFrame): Promise<PublishableFrame> {
  const point = await findPoint(event, pointId)
  if (!point) throw apiError('NOT_FOUND', 'No encontramos este punto de foto.')
  if (point.retired_at !== null) throw apiError('BAD_REQUEST', 'Este punto de foto ya no está activo.')
  const storagePath = `${pointFolder(point.project_id, pointId)}/${frame.id}.jpg`
  await storePhoto(event, storagePath, frame.photo)
  await refusingInWords((tolerate) =>
    supabaseRequest(event, SupabaseApi.REST, Table.FRAMES, {
      method: 'POST',
      query: { on_conflict: 'id' },
      headers: { Prefer: 'resolution=ignore-duplicates' },
      body: {
        id: frame.id,
        point_id: pointId,
        project_id: point.project_id,
        taken_at: frame.capturedAt,
        framing: frame.framing,
        storage_path: storagePath,
      },
      tolerate,
    }),
  )
  const saved = await findPublishable(event, frame.id)
  if (!saved) throw apiError('SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.')
  return saved
}

const PUBLISHABLE_COLUMNS =
  'id,project_id,taken_at,taker_name,first_of_day,published_at,storage_path,point:photo_points(name),project:projects(discord_thread_id)'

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

/** The first frames of days still to post in an obra, oldest first: a frame whose post failed is tried again. */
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
      order: 'taken_at.asc',
      limit,
    },
  })
  return z.array(PublishableRowSchema).parse(rows).map(publishableOf)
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
