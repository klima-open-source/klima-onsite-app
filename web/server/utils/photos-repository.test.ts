import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PhotoFraming } from '~/features/fotograma/types'
import {
  addFrame,
  createPoint,
  editPoint,
  listFrames,
  listPoints,
  listTodayPoints,
  setReference,
} from '~~/server/utils/photos-repository'

// Where the photos of the day are kept: the folder a file goes in (the reports' bucket, the project's folder),
// what the database refuses on purpose and how it is said, and that a retry is the same point or frame.
// Supabase is a stand-in answering as PostgREST does.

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

/** A refusal as PostgREST sends it: a FetchError whose body carries the SQLSTATE and the function's words. */
function refusal(code: string, message: string, status = 400): FetchError {
  const error = new FetchError('refused')
  error.data = { code, message }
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

beforeEach(() => supabaseRequest.mockReset())

describe('the points asked today', () => {
  it('maps the rows, with the day and the obra of the caller', async () => {
    answers([
      { id: POINT, project_id: PROJECT, name: 'Entrada', hint: null, covered: true, today: '2026-12-03' },
      { id: FRAME, project_id: PROJECT, name: 'Fondo', hint: 'Desde el portón', covered: false, today: '2026-12-03' },
    ])

    expect(await listTodayPoints(event)).toEqual({
      today: '2026-12-03',
      projectId: PROJECT,
      points: [
        { id: POINT, name: 'Entrada', hint: null, covered: true },
        { id: FRAME, name: 'Fondo', hint: 'Desde el portón', covered: false },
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

  it('stores the photo in the project\'s folder of the reports\' bucket, then the row that names it', async () => {
    answers(null, null)

    await createPoint(event, point, PHOTO)

    const path = `${PROJECT}/photo-points/${POINT}/reference-${POINT}.jpg`
    expect(call(0).api).toBe('/storage/v1')
    expect(call(0).path).toBe(`/object/report-media/${path}`)
    expect(call(1).path).toBe('/photo_points')
    expect(call(1).request?.body).toEqual({
      id: POINT,
      project_id: PROJECT,
      name: 'Entrada',
      hint: 'Mirando a la mesa 1',
      reference_path: path,
    })
    // The retry of the same point is the same point.
    expect(call(1).request?.headers).toEqual({ Prefer: 'resolution=ignore-duplicates' })
  })

  it('says the fourth point is refused in the database\'s own words', async () => {
    answers(null, refusal('23514', 'Esta obra ya tiene 3 puntos de foto.'))

    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({
      statusCode: 400,
      data: { message: 'Esta obra ya tiene 3 puntos de foto.' },
    })
  })

  it('never shows a constraint\'s own words', async () => {
    answers(null, refusal('23514', 'new row violates check constraint "photo_points_name_check"'))

    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({
      data: { message: 'El servidor no aceptó los datos.' },
    })
  })

  it('a repeated name is a conflict, a person who may not create is forbidden', async () => {
    answers(null, refusal('23505', 'duplicate key value violates unique constraint', 409))
    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({ statusCode: 409 })

    answers(null, refusal('42501', 'new row violates row-level security policy', 403))
    await expect(createPoint(event, point, PHOTO)).rejects.toMatchObject({ statusCode: 403 })
  })
})

describe('a new frame', () => {
  const frame = { id: FRAME, framing: PhotoFraming.SAME, capturedAt: '2026-12-03T12:00:00.000Z', photo: PHOTO }
  const saved = {
    id: FRAME,
    project_id: PROJECT,
    taken_at: '2026-12-03T12:00:00+00:00',
    taker_name: 'Ana Residente',
    first_of_day: true,
    published_at: null,
    storage_path: `${PROJECT}/photo-points/${POINT}/${FRAME}.jpg`,
    point: { name: 'Entrada' },
    project: { discord_thread_id: '1384510618622758952' },
  }

  it('is stored in the point\'s folder, and the day, the author and the cover are the database\'s to say', async () => {
    answers([{ project_id: PROJECT, retired_at: null }], null, null, [saved])

    const published = await addFrame(event, POINT, frame)

    expect(call(1).path).toBe(`/object/report-media/${PROJECT}/photo-points/${POINT}/${FRAME}.jpg`)
    const body = call(2).request?.body
    expect(body).toEqual({
      id: FRAME,
      point_id: POINT,
      project_id: PROJECT,
      taken_at: '2026-12-03T12:00:00.000Z',
      framing: 'same',
      storage_path: `${PROJECT}/photo-points/${POINT}/${FRAME}.jpg`,
    })
    expect(body).not.toHaveProperty('taken_on')
    expect(body).not.toHaveProperty('taken_by')
    expect(body).not.toHaveProperty('first_of_day')
    expect(published).toMatchObject({ firstOfDay: true, pointName: 'Entrada', threadId: '1384510618622758952' })
  })

  it('a point the caller does not read is not found, and a retired one takes no more frames', async () => {
    answers([])
    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({ statusCode: 404 })

    answers([{ project_id: PROJECT, retired_at: '2026-12-01T00:00:00+00:00' }])
    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({ statusCode: 400 })
    expect(supabaseRequest).toHaveBeenCalledTimes(1)
  })

  it('an hour the database refuses is said to the phone', async () => {
    answers([{ project_id: PROJECT, retired_at: null }], null, refusal('22023', 'La foto trae una hora futura.'))

    await expect(addFrame(event, POINT, frame)).rejects.toMatchObject({
      statusCode: 400,
      data: { message: 'La foto trae una hora futura.' },
    })
  })
})

describe('reading and changing', () => {
  it('a page of frames says whether there is more', async () => {
    const row = (id: string) => ({
      id,
      point_id: POINT,
      taken_on: '2026-12-03',
      taken_at: '2026-12-03T12:00:00+00:00',
      taker_name: 'Ana',
      framing: 'same',
      first_of_day: true,
      published_at: null,
    })
    answers([row('a'), row('b'), row('c')])

    const page = await listFrames(event, POINT, { limit: 2, offset: 0 })

    expect(page.items.map((item) => item.id)).toEqual(['a', 'b'])
    expect(page.hasMore).toBe(true)
    expect(call(0).request?.query).toMatchObject({ limit: 3, offset: 0, order: 'taken_at.asc,id.asc' })
  })

  it('a page of points carries its obra', async () => {
    answers([
      {
        id: POINT,
        project_id: PROJECT,
        name: 'Entrada',
        hint: null,
        created_at: '2026-12-01T00:00:00+00:00',
        retired_at: null,
        project: { code: '0054', name: 'Magangué' },
      },
    ])

    expect(await listPoints(event, { limit: 100, offset: 0 })).toEqual({
      items: [
        {
          id: POINT,
          projectId: PROJECT,
          projectCode: '0054',
          projectName: 'Magangué',
          name: 'Entrada',
          hint: null,
          createdAt: '2026-12-01T00:00:00+00:00',
          retiredAt: null,
        },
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
