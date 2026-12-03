import type { H3Event, MultiPartData } from 'h3'
import type * as AfterResponse from '~~/server/utils/after-response'
import type * as Photos from '~~/server/utils/photos-repository'
import type * as Publish from '~~/server/utils/publish-photo-frame'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { PhotoFraming } from '~/features/fotograma/types'
import { UserRole } from '~/types/user'
import { PHOTO_WITH_GPS } from '~~/server/utils/fixtures/photo-with-gps'
import addFrame from './[id]/frames.post'
import createPoint from './index.post'
import editPoint from './[id].put'
import today from './today.get'
import frames from './[id]/frames.get'
import image from '../photo-frames/[id]/image.get'
import republish from '../photo-frames/[id]/republish.post'

// What the routes of «Foto del día» ask of the caller and do with what she sends: the permission each needs, that
// a photo is stored without where it was taken, that the phone's clock is corrected, and that posting the frame to
// Discord can never fail the upload.

const repository = vi.hoisted(() => ({
  addFrame: vi.fn<typeof Photos.addFrame>(),
  setReference: vi.fn<typeof Photos.setReference>(),
  createPoint: vi.fn<typeof Photos.createPoint>(),
  editPoint: vi.fn<typeof Photos.editPoint>(),
  listTodayPoints: vi.fn<typeof Photos.listTodayPoints>(),
  listFrames: vi.fn<typeof Photos.listFrames>(),
  findFramePath: vi.fn<typeof Photos.findFramePath>(),
  downloadPhoto: vi.fn<typeof Photos.downloadPhoto>(),
  findPublishable: vi.fn<typeof Photos.findPublishable>(),
  reopenPublication: vi.fn<typeof Photos.reopenPublication>(),
}))
vi.mock('~~/server/utils/photos-repository', () => repository)

const publisher = vi.hoisted(() => ({
  publishFrameAndCatchUp: vi.fn<typeof Publish.publishFrameAndCatchUp>(),
}))
vi.mock('~~/server/utils/publish-photo-frame', () => publisher)

const after = vi.hoisted(() => ({ afterResponse: vi.fn<typeof AfterResponse.afterResponse>() }))
vi.mock('~~/server/utils/after-response', () => after)

let parts: MultiPartData[] = []
let body: unknown = null
vi.stubGlobal('readMultipartFormData', async () => parts)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('setResponseStatus', () => {})
const headers: Record<string, string> = {}
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  headers[name] = value
})

const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const POINT = '30000000-0000-4000-8000-000000000001'
const FRAME = '40000000-0000-4000-8000-000000000001'

const field = (name: string, value: string): MultiPartData => ({ name, data: Buffer.from(value) })
const file = (name: string, type: string, data: Uint8Array): MultiPartData => ({
  name,
  type,
  filename: 'x.jpg',
  data: Buffer.from(data),
})

function eventFor(role: UserRole, params: Record<string, string> = {}) {
  const requirePermission = vi.fn()
  const event = {
    context: { requirePermission, user: { id: 'persona', role }, accessToken: 'token', params },
  } as unknown as H3Event
  return { event, requirePermission }
}

function frameParts(changes: Record<string, string> = {}): MultiPartData[] {
  const fields = {
    id: FRAME,
    framing: PhotoFraming.SAME,
    capturedAt: '2026-12-03T12:00:00.000Z',
    ...changes,
  }
  return [
    ...Object.entries(fields).map(([name, value]) => field(name, value)),
    file('file', 'image/jpeg', PHOTO_WITH_GPS),
  ]
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(logger, 'error').mockImplementation(() => '')
  repository.addFrame.mockResolvedValue({
    id: FRAME,
    projectId: PROJECT,
    takenAt: '2026-12-03T12:00:00.000Z',
    takerName: 'Ana',
    pointName: 'Entrada',
    storagePath: 'x',
    threadId: null,
    firstOfDay: true,
    published: false,
    gaveUp: false,
  })
  publisher.publishFrameAndCatchUp.mockResolvedValue()
  repository.setReference.mockResolvedValue()
  repository.reopenPublication.mockResolvedValue()
  for (const name of Object.keys(headers)) Reflect.deleteProperty(headers, name)
})

describe('permissions', () => {
  it('each route asks for its own', async () => {
    const asked = async (handler: (event: H3Event) => unknown, params = {}) => {
      const { event, requirePermission } = eventFor(UserRole.RESIDENT, params)
      parts = []
      body = {}
      await Promise.resolve(handler(event)).catch(() => undefined)
      return requirePermission.mock.calls[0]?.[0]
    }
    expect(await asked(today)).toBe('photos:read')
    expect(await asked(addFrame, { id: POINT })).toBe('photos:capture')
    expect(await asked(createPoint)).toBe('photos:create')
    expect(await asked(editPoint, { id: POINT })).toBe('photos:manage')
    expect(await asked(frames, { id: POINT })).toBe('photos:watch')
    expect(await asked(image, { id: FRAME })).toBe('photos:watch')
    expect(await asked(republish, { id: FRAME })).toBe('photos:manage')
  })
})

describe('POST /api/photo-points/:id/frames', () => {
  it('stores the photo without the place it was taken, and the same capture time', async () => {
    parts = frameParts()
    const { event } = eventFor(UserRole.STOREKEEPER, { id: POINT })

    await addFrame(event)

    const [, pointId, frame] = repository.addFrame.mock.calls[0] ?? []
    expect(pointId).toBe(POINT)
    expect(frame).toMatchObject({ id: FRAME, framing: 'same', capturedAt: '2026-12-03T12:00:00.000Z' })
    const stored = Buffer.from(frame?.photo ?? []).toString('latin1')
    expect(stored).not.toContain('Samsung')
    expect(frame?.photo.length).toBeLessThan(PHOTO_WITH_GPS.length)
  })

  it('moves a capture time written by a wrong clock by the phone\'s error', async () => {
    const serverNow = Date.now()
    // The phone believes it is an hour earlier than it is.
    parts = frameParts({
      capturedAt: new Date(serverNow - 3_600_000).toISOString(),
      clientNow: new Date(serverNow - 3_600_000).toISOString(),
    })
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    await addFrame(event)

    const captured = repository.addFrame.mock.calls[0]?.[2].capturedAt ?? ''
    expect(Math.abs(new Date(captured).getTime() - serverNow)).toBeLessThan(5_000)
  })

  it('posts it after the answer, and a post that fails fails nothing', async () => {
    parts = frameParts()
    publisher.publishFrameAndCatchUp.mockRejectedValue(new Error('discord down'))
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    await expect(addFrame(event)).resolves.toBeNull()

    expect(after.afterResponse).toHaveBeenCalledTimes(1)
    // What was handed to the platform is the work, which has swallowed its own failure.
    await expect(after.afterResponse.mock.calls[0]?.[1]).resolves.toBeUndefined()
    expect(logger.error).toHaveBeenCalled()
  })

  it('makes it the reference when the resident asked, after it is stored', async () => {
    parts = frameParts({ useAsReference: 'true' })
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    await addFrame(event)

    expect(repository.setReference).toHaveBeenCalledWith(event, POINT, FRAME)
  })

  it('a refusal of the reference never makes the phone think the photo was not sent', async () => {
    parts = frameParts({ useAsReference: 'true' })
    repository.setReference.mockRejectedValue(new Error('No puedes cambiar la referencia.'))
    const { event } = eventFor(UserRole.SAFETY_OFFICER, { id: POINT })

    await expect(addFrame(event)).resolves.toBeNull()

    expect(repository.addFrame).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalled()
    expect(after.afterResponse).toHaveBeenCalledTimes(1)
  })

  it('a frame stored by an earlier try, no longer readable by her, is answered stored and posts nothing', async () => {
    parts = frameParts()
    repository.addFrame.mockResolvedValue(null)
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    await expect(addFrame(event)).resolves.toBeNull()

    expect(after.afterResponse).not.toHaveBeenCalled()
  })

  it('leaves the reference alone when nobody asked', async () => {
    parts = frameParts()
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    await addFrame(event)

    expect(repository.setReference).not.toHaveBeenCalled()
  })

  it('refuses an unreadable photo with the reason the phone tells apart', async () => {
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    parts = [...frameParts().filter((part) => part.name !== 'file'), file('file', 'image/jpeg', Uint8Array.from([1, 2, 3, 4, 5]))]

    await expect(addFrame(event)).rejects.toMatchObject({
      statusCode: 400,
      data: { payload: { reason: 'invalid_photo' } },
    })
  })

  it('refuses what is not a photo it can read, before storing anything', async () => {
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    parts = [...frameParts().filter((part) => part.name !== 'file'), file('file', 'image/png', PHOTO_WITH_GPS)]
    await expect(addFrame(event)).rejects.toMatchObject({ statusCode: 400 })

    parts = [...frameParts().filter((part) => part.name !== 'file'), file('file', 'image/jpeg', Uint8Array.from([1, 2, 3, 4, 5]))]
    await expect(addFrame(event)).rejects.toMatchObject({ statusCode: 400 })

    parts = frameParts().filter((part) => part.name !== 'file')
    await expect(addFrame(event)).rejects.toMatchObject({ statusCode: 400 })

    expect(repository.addFrame).not.toHaveBeenCalled()
  })

  it('refuses a framing it does not know and a time that is not one', async () => {
    const { event } = eventFor(UserRole.RESIDENT, { id: POINT })

    parts = frameParts({ framing: 'borroso' })
    await expect(addFrame(event)).rejects.toMatchObject({ statusCode: 400 })
    parts = frameParts({ capturedAt: 'ayer' })
    await expect(addFrame(event)).rejects.toMatchObject({ statusCode: 400 })
    expect(repository.addFrame).not.toHaveBeenCalled()
  })
})

describe('POST /api/photo-points', () => {
  const pointParts = (changes: Record<string, string> = {}) => [
    ...Object.entries({
      id: POINT,
      projectId: PROJECT,
      name: ' Entrada ',
      hint: 'Desde el portón',
      ...changes,
    }).map(([name, value]) => field(name, value)),
    file('file', 'image/jpeg', PHOTO_WITH_GPS),
  ]

  it('creates the point with a trimmed name and the photo without its place', async () => {
    parts = pointParts()
    const { event } = eventFor(UserRole.RESIDENT)

    await createPoint(event)

    const [, point, photo] = repository.createPoint.mock.calls[0] ?? []
    expect(point).toEqual({ id: POINT, projectId: PROJECT, name: 'Entrada', hint: 'Desde el portón' })
    expect(Buffer.from(photo ?? []).toString('latin1')).not.toContain('Samsung')
  })

  it('an empty hint is no hint, and the limits are the database\'s: 40 letters of name, 80 of hint', async () => {
    const { event } = eventFor(UserRole.RESIDENT)

    parts = pointParts({ hint: '  ' })
    await createPoint(event)
    expect(repository.createPoint.mock.calls[0]?.[1].hint).toBeNull()

    parts = pointParts({ name: 'x'.repeat(41) })
    await expect(createPoint(event)).rejects.toMatchObject({ statusCode: 400 })
    parts = pointParts({ hint: 'x'.repeat(81) })
    await expect(createPoint(event)).rejects.toMatchObject({ statusCode: 400 })
    parts = pointParts({ name: '   ' })
    await expect(createPoint(event)).rejects.toMatchObject({ statusCode: 400 })
    expect(repository.createPoint).toHaveBeenCalledTimes(1)
  })
})

describe('PUT /api/photo-points/:id', () => {
  it('needs something to change', async () => {
    const { event } = eventFor(UserRole.ADMIN, { id: POINT })

    body = {}
    await expect(editPoint(event)).rejects.toMatchObject({ statusCode: 400 })
    body = { retired: true }
    await editPoint(event)
    expect(repository.editPoint).toHaveBeenCalledWith(event, POINT, { retired: true })
  })
})

describe('GET /api/photo-points/:id/frames', () => {
  it('pages by the cursor the page before gave, never by a count', async () => {
    repository.listFrames.mockResolvedValue({ items: [], hasMore: false, next: null })
    const { event } = eventFor(UserRole.COORDINATOR, { id: POINT })
    const cursor = `2026-12-03T12:00:00+00:00|${FRAME}`
    vi.stubGlobal('getQuery', () => ({ limit: '50', after: cursor }))

    await frames(event)

    expect(repository.listFrames).toHaveBeenCalledWith(event, POINT, { limit: 50, after: cursor })
  })

  it('refuses a cursor that is not one, and an offset is not a way in', async () => {
    const { event } = eventFor(UserRole.COORDINATOR, { id: POINT })
    vi.stubGlobal('getQuery', () => ({ after: 'x"),or=(id.gt.0' }))
    await expect(frames(event)).rejects.toMatchObject({ statusCode: 400 })

    vi.stubGlobal('getQuery', () => ({ offset: '5' }))
    await frames(event)
    expect(repository.listFrames).toHaveBeenLastCalledWith(event, POINT, { limit: 100 })
  })
})

describe('GET /api/photo-frames/:id/image', () => {
  it('serves the photo rewritten without metadata, and lets the browser keep it', async () => {
    repository.findFramePath.mockResolvedValue('obra/punto/frame-x.jpg')
    repository.downloadPhoto.mockResolvedValue(new Blob(['jpg']))
    const { event } = eventFor(UserRole.COORDINATOR, { id: FRAME })

    await image(event)

    // `downloadPhoto` is what rewrites it (its own test); the route never reads the bytes any other way.
    expect(repository.downloadPhoto).toHaveBeenCalledWith(event, 'obra/punto/frame-x.jpg')
    expect(headers['content-type']).toBe('image/jpeg')
    expect(headers['cache-control']).toBe('private, max-age=31536000, immutable')
  })

  it('a frame she does not read is not found', async () => {
    repository.findFramePath.mockResolvedValue(null)
    const { event } = eventFor(UserRole.COORDINATOR, { id: FRAME })

    await expect(image(event)).rejects.toMatchObject({ statusCode: 404 })
    expect(repository.downloadPhoto).not.toHaveBeenCalled()
  })
})

describe('POST /api/photo-frames/:id/republish', () => {
  it('reopens the frame and posts it after the answer', async () => {
    repository.findPublishable.mockResolvedValue({
      id: FRAME, projectId: PROJECT, takenAt: '2026-12-03T12:00:00.000Z', takerName: 'Ana', pointName: 'Entrada',
      storagePath: 'x', threadId: '1', firstOfDay: true, published: false, gaveUp: false,
    })
    const { event } = eventFor(UserRole.ADMIN, { id: FRAME })

    await expect(republish(event)).resolves.toBeNull()

    expect(repository.reopenPublication).toHaveBeenCalledWith(event, FRAME)
    expect(after.afterResponse).toHaveBeenCalledTimes(1)
  })

  it('a refusal of the database (not an admin) is the answer, and nothing is posted', async () => {
    repository.reopenPublication.mockRejectedValue(new Error('refused'))
    const { event } = eventFor(UserRole.ADMIN, { id: FRAME })

    await expect(republish(event)).rejects.toThrow('refused')
    expect(after.afterResponse).not.toHaveBeenCalled()
  })
})
