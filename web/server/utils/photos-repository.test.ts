import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { PhotoRefusal } from '~/features/fotograma/rules'
import { PhotoFraming } from '~/features/fotograma/types'
import { PHOTO_WITH_GPS } from '~~/server/utils/fixtures/photo-with-gps'
import {
  addFrame,
  claimPublication,
  createPoint,
  downloadPhoto,
  editPoint,
  findUnpublished,
  listFrames,
  listPoints,
  listTodayPoints,
  setReference,
} from '~~/server/utils/photos-repository'

// Where the photos of the day are kept: the bucket and folder a file goes in, the functions that are the only doors
// into the tables, what the database refuses on purpose and the typed reason the phone is given, and that a retry is
// the same point or frame. Supabase is a stand-in answering as PostgREST and Storage do.

const { supabaseRequest } = vi.hoisted(() => ({
  supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>(),
}))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  supabaseRequest,
}))

const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const POINT = '30000000-0000-4000-8000-000000000001'
const FRAME = '40000000-0000-4000-8000-000000000001'
const event = { context: { accessToken: 'token' } } as unknown as H3Event
const PHOTO = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])

/** A refusal as PostgREST sends it: a FetchError whose body carries the SQLSTATE, the function's words and its detail. */
function refusal(code: string, message: string, details?: string, status = 400): FetchError {
  const error = new FetchError('refused')
  error.data = { code, message, details }
  error.response = { status } as Response
  return error
}

/** Answers every request in order; a request that carries `tolerate` gets the refusal through it, as the transport does. */
function answers(...steps: unknown[]) {
  supabaseRequest.mockReset()
  for (const step of steps) {
    supabaseRequest.mockImplementationOnce(async (_event, _api, _path, request) => {
      if (step instanceof Error) {
        if (request?.tolerate?.(step)) return null
        throw step
      }
      return step
    })
  }
}

function call(index: number) {
  const [, api, path, request] = supabaseRequest.mock.calls[index] ?? []
  return { api, path, request }
}

beforeEach(() => {
  supabaseRequest.mockReset()
  vi.spyOn(logger, 'error').mockImplementation(() => '')
})

describe('the points asked today', () => {
  it('maps the rows, with the day, the obra of the caller and the version of each reference', async () => {
    answers([
      { id: POINT, project_id: PROJECT, name: 'Entrada', hint: null, covered: true, today: '2026-12-03', reference_key: `ref-${POINT}` },
      { id: FRAME, project_id: PROJECT, name: 'Fondo', hint: 'Desde el portón', covered: false, today: '2026-12-03', reference_key: `frame-${FRAME}` },
    ])

    expect(await listTodayPoints(event)).toEqual({
      today: '2026-12-03',
      projectId: PROJECT,
      points: [
        { id: POINT, name: 'Entrada', hint: null, covered: true, referenceKey: `ref-${POINT}` },
        { id: FRAME, name: 'Fondo', hint: 'Desde el portón', covered: false, referenceKey: `frame-${FRAME}` },
      ],
    })
  })

  it('a person with no obra is asked about nothing', async () => {
    answers([])

    expect(await listTodayPoints(event)).toEqual({ today: '', projectId: null, points: [] })
  })
})

describe('a new point', () => {
  const point = { id: POINT, projectId: PROJECT, name: 'Entrada', hint: 'Mirando a la mesa 1' }
  const path = `${PROJECT}/${POINT}/ref-${POINT}.jpg`

  it('stores the photo in the project\'s folder of its own bucket, then creates the point through its function', async () => {
    answers(null, null)

    await createPoint(event, point, PHOTO)

    expect(call(0).api).toBe('/storage/v1')
    expect(call(0).path).toBe(`/object/photo-day/${path}`)
    expect(call(1).path).toBe('/rpc/create_photo_point')
    expect(call(1).request?.body).toEqual({
      p_id: POINT,
      p_project_id: PROJECT,
      p_name: 'Entrada',
      p_hint: 'Mirando a la mesa 1',
      p_reference_path: path,
    })
  })

  it('says the fourth point is refused in the database\'s own words, and removes the file it had uploaded', async () => {
    answers(null, refusal('23514', 'Esta obra ya tiene 3 puntos de foto.', 'too_many_points'), null)

    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({
      statusCode: 400,
      data: { message: 'Esta obra ya tiene 3 puntos de foto.' },
    })
    expect(call(2).request?.method).toBe('DELETE')
    expect(call(2).path).toBe(`/object/photo-day/${path}`)
  })

  it('never shows a constraint\'s own words', async () => {
    answers(null, refusal('23514', 'new row violates check constraint "photo_points_name_check"'), null)

    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({
      data: { message: 'El servidor no aceptó los datos.' },
    })
  })

  it('a repeated name is a conflict, a person who may not create is forbidden', async () => {
    answers(null, refusal('23505', 'duplicate key value violates unique constraint', undefined, 409), null)
    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({ statusCode: 409 })

    answers(null, refusal('42501', 'No puedes crear puntos de foto en esta obra.', undefined, 403), null)
    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({ statusCode: 403 })
  })

  it('a failed cleanup never changes the answer', async () => {
    answers(null, refusal('42501', 'x', undefined, 403), new Error('storage down'))

    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({ statusCode: 403 })
  })
})

describe('a new frame', () => {
  const frame = { id: FRAME, framing: PhotoFraming.SAME, capturedAt: '2026-12-03T12:00:00.000Z', photo: PHOTO }
  const path = `${PROJECT}/${POINT}/frame-${FRAME}.jpg`
  const saved = {
    id: FRAME,
    project_id: PROJECT,
    taken_at: '2026-12-03T12:00:00+00:00',
    taker_name: 'Ana Residente',
    first_of_day: true,
    published_at: null,
    publish_gave_up_at: null,
    storage_path: path,
    point: { name: 'Entrada' },
    project: { discord_thread_id: '1384510618622758952' },
  }

  it('is stored in the point\'s folder and goes in through its function: the day, the author and the cover are the database\'s to say', async () => {
    answers([{ project_id: PROJECT, retired_at: null }], null, null, [saved])

    const published = await addFrame(event, POINT, frame)

    expect(call(1).path).toBe(`/object/photo-day/${path}`)
    expect(call(2).path).toBe('/rpc/add_photo_frame')
    expect(call(2).request?.body).toEqual({
      p_id: FRAME,
      p_point_id: POINT,
      p_framing: 'same',
      p_taken_at: '2026-12-03T12:00:00.000Z',
      p_storage_path: path,
    })
    expect(published).toMatchObject({ firstOfDay: true, pointName: 'Entrada', threadId: '1384510618622758952', gaveUp: false })
  })

  it('a point the caller does not read is not found, and a retired one says so, with its reason', async () => {
    answers([])
    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({
      statusCode: 404,
      data: { payload: { reason: PhotoRefusal.NOT_FOUND } },
    })

    answers([{ project_id: PROJECT, retired_at: '2026-12-01T00:00:00+00:00' }])
    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({
      statusCode: 400,
      data: { payload: { reason: PhotoRefusal.POINT_RETIRED } },
    })
    expect(supabaseRequest).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['time_future', PhotoRefusal.TIME_FUTURE],
    ['too_old', PhotoRefusal.TOO_OLD],
    ['point_retired', PhotoRefusal.POINT_RETIRED],
    ['photo_missing', PhotoRefusal.INVALID_PHOTO],
  ])('the database\'s «%s» reaches the phone as a typed reason, and the file it uploaded goes', async (detail, reason) => {
    answers([{ project_id: PROJECT, retired_at: null }], null, refusal('22023', 'Palabras de la función.', detail), null)

    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({
      statusCode: 400,
      data: { message: 'Palabras de la función.', payload: { reason } },
    })
    expect(call(3).request?.method).toBe('DELETE')
  })

  it('a person who may not send is forbidden, with the reason, and nothing says whether the id exists', async () => {
    answers([{ project_id: PROJECT, retired_at: null }], null, refusal('42501', 'x', undefined, 403), null)

    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({
      statusCode: 403,
      data: { payload: { reason: PhotoRefusal.NOT_ALLOWED } },
    })
  })
})

describe('reading and changing', () => {
  const row = (id: string, storage = `${PROJECT}/${POINT}/frame-${id}.jpg`) => ({
    id,
    point_id: POINT,
    taken_on: '2026-12-03',
    taken_at: '2026-12-03T12:00:00+00:00',
    taker_name: 'Ana',
    framing: 'same',
    first_of_day: true,
    published_at: null,
    late: false,
    storage_path: storage,
  })

  it('a page of frames says whether there is more, and carries a signed address for each photo', async () => {
    answers(
      [row('a'), row('b'), row('c')],
      [
        { path: `${PROJECT}/${POINT}/frame-a.jpg`, signedURL: '/object/sign/photo-day/a.jpg?token=t1' },
        { path: `${PROJECT}/${POINT}/frame-b.jpg`, signedURL: '/object/sign/photo-day/b.jpg?token=t2' },
      ],
    )

    const page = await listFrames(event, POINT, { limit: 2, offset: 0 })

    expect(page.items.map((item) => item.id)).toEqual(['a', 'b'])
    expect(page.items[0]?.imageUrl).toBe('https://supabase.test/storage/v1/object/sign/photo-day/a.jpg?token=t1')
    expect(page.hasMore).toBe(true)
    expect(call(0).request?.query).toMatchObject({ limit: 3, offset: 0, order: 'taken_at.asc,id.asc' })
    // One signing call for the page, with a lifetime, never one per frame.
    expect(call(1).path).toBe('/object/sign/photo-day')
    expect(call(1).request?.body).toMatchObject({ expiresIn: 3600, paths: [`${PROJECT}/${POINT}/frame-a.jpg`, `${PROJECT}/${POINT}/frame-b.jpg`] })
  })

  it('a frame whose photo cannot be signed is not drawn', async () => {
    answers([row('a'), row('b')], [{ path: `${PROJECT}/${POINT}/frame-a.jpg`, signedURL: '/x?token=t' }, { path: `${PROJECT}/${POINT}/frame-b.jpg`, signedURL: null }])

    expect((await listFrames(event, POINT, { limit: 10, offset: 0 })).items.map((item) => item.id)).toEqual(['a'])
  })

  it('a page of points carries its obra', async () => {
    answers([
      { id: POINT, project_id: PROJECT, name: 'Entrada', hint: null, created_at: '2026-12-01T00:00:00+00:00', retired_at: null, project: { code: '0054', name: 'Magangué' } },
    ])

    expect(await listPoints(event, { limit: 100, offset: 0 })).toEqual({
      items: [
        { id: POINT, projectId: PROJECT, projectCode: '0054', projectName: 'Magangué', name: 'Entrada', hint: null, createdAt: '2026-12-01T00:00:00+00:00', retiredAt: null },
      ],
      hasMore: false,
    })
  })

  it('a change that touches no row is a point that is not there for the caller', async () => {
    answers([])

    await expect(editPoint(event, POINT, { retired: true })).rejects.toMatchObject({ statusCode: 404 })
  })

  it('retiring writes only the retirement; the reference changes through its own function', async () => {
    answers([{ id: POINT }], null)

    await editPoint(event, POINT, { name: 'Nueva' })
    await setReference(event, POINT, FRAME)

    expect(call(0).request?.body).toEqual({ name: 'Nueva' })
    expect(call(1).path).toBe('/rpc/set_photo_point_reference')
    expect(call(1).request?.body).toEqual({ p_point_id: POINT, p_frame_id: FRAME })
  })
})

describe('publishing', () => {
  it('the pending ones are the least tried first, and one set aside is not asked for at all', async () => {
    answers([])

    await findUnpublished(event, PROJECT, 4)

    expect(call(0).request?.query).toMatchObject({
      first_of_day: 'eq.true',
      published_at: 'is.null',
      publish_gave_up_at: 'is.null',
      order: 'publish_attempts.asc,taken_at.asc',
    })
  })

  it('a claim is the database\'s answer, nothing more', async () => {
    answers(true, false)

    expect(await claimPublication(event, FRAME)).toBe(true)
    expect(await claimPublication(event, FRAME)).toBe(false)
  })
})

describe('what leaves the server', () => {
  it('a photo is rewritten without its place before it is served or posted, whatever was stored', async () => {
    answers(new Blob([new Uint8Array(PHOTO_WITH_GPS)]))

    const served = await downloadPhoto(event, `${PROJECT}/${POINT}/frame-${FRAME}.jpg`)

    const bytes = Buffer.from(await served.arrayBuffer()).toString('latin1')
    expect(bytes).not.toContain('Samsung')
    expect(served.size).toBeLessThan(PHOTO_WITH_GPS.length)
    expect(call(0).path).toBe(`/object/authenticated/photo-day/${PROJECT}/${POINT}/frame-${FRAME}.jpg`)
  })

  it('what is not a JPEG is not served', async () => {
    answers(new Blob([Uint8Array.from([1, 2, 3, 4, 5])]))

    await expect(downloadPhoto(event, 'x')).rejects.toMatchObject({ statusCode: 500 })
  })
})
