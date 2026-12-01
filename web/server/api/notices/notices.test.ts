import type { H3Event, MultiPartData } from 'h3'
import type { Permission } from '~/config/permissions'
import type { User } from '~/types/user'
import type * as NoticesRepository from '~~/server/utils/notices-repository'
import type * as SendNotice from '~~/server/utils/send-notice'
import { isError } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { hasPermission } from '~/core/permissions'
import { MAX_MEDIA_BYTES } from '~/features/reports/media'
import { NoticeBox, NoticeKind } from '~/features/notices/types'
import { UserRole } from '~/types/user'
import audioOf from './[id]/audio.get'
import publish from './[id]/publish.post'
import list from './index.get'
import send from './index.post'

// What the notices endpoints take and answer. Sending itself — saving, the
// phones, Discord — is `send-notice.test.ts`; here it is a stand-in, and the
// parsing, the refusals and the choice of list are the real ones.

const sending = vi.hoisted(() => ({
  sendNotice: vi.fn<typeof SendNotice.sendNotice>(),
  publishNotice: vi.fn<typeof SendNotice.publishNotice>(),
}))
vi.mock('~~/server/utils/send-notice', () => sending)

const notices = vi.hoisted(() => ({
  listSentNotices: vi.fn<typeof NoticesRepository.listSentNotices>(),
  listMyNotices: vi.fn<typeof NoticesRepository.listMyNotices>(),
  findNoticeAudioPath: vi.fn<typeof NoticesRepository.findNoticeAudioPath>(),
  downloadNoticeAudio: vi.fn<typeof NoticesRepository.downloadNoticeAudio>(),
}))
vi.mock('~~/server/utils/notices-repository', () => notices)

const NOTICE = '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const MAGANGUE = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const DELIVERY = { id: NOTICE, recipients: 15, pushed: 3, posted: 1, projects: 1, threadless: 0 }

let body: unknown = null
let parts: MultiPartData[] = []
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('readMultipartFormData', async () => parts)
const setResponseHeader = vi.fn()
vi.stubGlobal('setResponseHeader', setResponseHeader)

function person(role: UserRole): User {
  return {
    id: `${role}-id`,
    email: `${role}@x.test`,
    name: null,
    role,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

interface Request {
  path?: string
  contentType?: string
  params?: Record<string, string>
}

/** A request from someone with `role`, refused as the real guard would refuse it. */
function eventAs(role: UserRole, request: Request = {}) {
  const requirePermission = vi.fn((permission: Permission) => {
    if (!hasPermission(ROLE_PERMISSIONS, role, permission)) {
      throw createError({ statusCode: 403, statusMessage: 'denied' })
    }
  })
  return {
    path: request.path ?? '/api/notices',
    node: { req: { headers: request.contentType ? { 'content-type': request.contentType } : {} } },
    context: {
      requirePermission,
      user: person(role),
      accessToken: 'token',
      params: request.params ?? {},
    },
  } as unknown as H3Event & { context: { requirePermission: typeof requirePermission } }
}

const json = (role: UserRole) => eventAs(role, { contentType: 'application/json' })
const form = (role: UserRole) =>
  eventAs(role, { contentType: 'multipart/form-data; boundary=----x' })

function field(name: string, value: string): MultiPartData {
  return { name, data: Buffer.from(value) }
}

function fields(values: Record<string, string>): MultiPartData[] {
  return Object.entries(values).map(([name, value]) => field(name, value))
}

function audioPart(type: string, bytes = 3): MultiPartData {
  return { name: 'audio', filename: 'audio', type, data: Buffer.alloc(bytes, 1) }
}

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T15:00:00Z'))
  for (const mock of [...Object.values(notices), ...Object.values(sending), setResponseHeader]) {
    mock.mockReset()
  }
  sending.sendNotice.mockResolvedValue(DELIVERY)
  body = null
  parts = []
})

afterEach(() => {
  vi.useRealTimers()
})

describe('POST /api/notices from the app before office reports', () => {
  it('still sends its avisos as JSON, with an id of the server’s', async () => {
    const event = json(UserRole.COORDINATOR)
    body = { body: '  Mañana no hay ingreso antes de las 7:00.  ', projectIds: [MAGANGUE] }

    await expect(send(event)).resolves.toEqual(DELIVERY)

    expect(event.context.requirePermission).toHaveBeenCalledWith('notices:send')
    expect(sending.sendNotice).toHaveBeenCalledExactlyOnceWith(
      event,
      {
        id: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        ),
        kind: NoticeKind.NOTICE,
        body: 'Mañana no hay ingreso antes de las 7:00.',
        projectIds: [MAGANGUE],
        hasAudio: false,
      },
      null,
    )
  })

  it('goes to everyone when no project is named', async () => {
    const event = json(UserRole.ADMIN)
    body = { body: 'Reunión de seguridad el lunes.', projectIds: null }

    await send(event)

    expect(sending.sendNotice).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ projectIds: null, kind: NoticeKind.NOTICE }),
      null,
    )
  })

  it.each([
    ['an empty notice', { body: '   ', projectIds: null }],
    ['one over 500 characters', { body: 'x'.repeat(501), projectIds: null }],
    ['one to no project at all', { body: 'Hola', projectIds: [] }],
    ['one to a project that is not an id', { body: 'Hola', projectIds: ['magangue'] }],
    ['something that is not a notice', 'Hola'],
  ])('refuses %s before anything is saved', async (_case, input) => {
    body = input

    expect(await statusOf(send(json(UserRole.COORDINATOR)))).toBe(400)
    expect(sending.sendNotice).not.toHaveBeenCalled()
  })

  it('refuses a resident', async () => {
    body = { body: 'Hola', projectIds: null }

    expect(await statusOf(send(json(UserRole.RESIDENT)))).toBe(403)
    expect(sending.sendNotice).not.toHaveBeenCalled()
  })
})

describe('POST /api/notices', () => {
  const office = {
    id: NOTICE,
    kind: NoticeKind.OFFICE_REPORT,
    body: 'Se pagó el anticipo del tracker.',
    projectIds: JSON.stringify([MAGANGUE]),
  }

  it('sends an office report written in the form', async () => {
    const event = form(UserRole.REGIONAL_LEADER)
    parts = fields(office)

    await expect(send(event)).resolves.toEqual(DELIVERY)

    expect(sending.sendNotice).toHaveBeenCalledExactlyOnceWith(
      event,
      {
        id: NOTICE,
        kind: NoticeKind.OFFICE_REPORT,
        body: 'Se pagó el anticipo del tracker.',
        projectIds: [MAGANGUE],
        hasAudio: false,
      },
      null,
    )
  })

  it.each([
    ['audio/webm;codecs=opus', 'audio/webm', 'webm'],
    // Firefox records ogg.
    ['audio/ogg; codecs=opus', 'audio/ogg', 'ogg'],
    ['audio/mp4', 'audio/mp4', 'm4a'],
  ])('sends an office report recorded as audio (%s)', async (type, mime, extension) => {
    const event = form(UserRole.ADMIN)
    parts = [...fields({ ...office, body: '' }), audioPart(type)]

    await send(event)

    const [, notice, audio] = sending.sendNotice.mock.calls[0] ?? []
    expect(notice).toEqual({
      id: NOTICE,
      kind: NoticeKind.OFFICE_REPORT,
      body: '',
      projectIds: [MAGANGUE],
      hasAudio: true,
    })
    expect(audio).toEqual({ data: expect.any(Blob), mime, extension })
    expect(audio?.data.size).toBe(3)
  })

  it.each([
    [
      'an audio of a type a voice note cannot be',
      () => [...fields(office), audioPart('video/mp4')],
    ],
    ['an empty audio', () => [...fields(office), audioPart('audio/webm', 0)]],
    [
      'an audio heavier than a voice note',
      () => [...fields(office), audioPart('audio/webm', MAX_MEDIA_BYTES + 1)],
    ],
    ['an office report to everyone', () => fields({ ...office, projectIds: 'null' })],
    ['an office report with neither text nor audio', () => fields({ ...office, body: ' ' })],
    [
      'an aviso with an audio',
      () => [...fields({ ...office, kind: NoticeKind.NOTICE }), audioPart('audio/webm')],
    ],
    ['projects that are not a list', () => fields({ ...office, projectIds: '[magangue' })],
    ['a notice without an id', () => fields({ ...office, id: '' })],
  ])('refuses %s before anything is saved', async (_case, build) => {
    parts = build()

    expect(await statusOf(send(form(UserRole.ADMIN)))).toBe(400)
    expect(sending.sendNotice).not.toHaveBeenCalled()
  })
})

describe('GET /api/notices', () => {
  const sent = [
    {
      id: NOTICE,
      kind: NoticeKind.NOTICE,
      authorName: 'Karol Domínguez',
      body: 'Hola',
      createdAt: '2026-11-30T12:00:00Z',
      recipients: 15,
      read: 12,
      hasAudio: false,
      unpostedProjects: 0,
      threadlessProjects: 0,
      mine: true,
    },
  ]

  it('without a box, gives whoever sends notices the ones sent, as the app before did', async () => {
    const event = eventAs(UserRole.COORDINATOR)
    notices.listSentNotices.mockResolvedValue(sent)

    await expect(list(event)).resolves.toEqual(sent)
    expect(event.context.requirePermission).toHaveBeenCalledWith('notices:read')
    expect(notices.listSentNotices).toHaveBeenCalledExactlyOnceWith(event, 'coordinador-id')
    expect(notices.listMyNotices).not.toHaveBeenCalled()
  })

  it('without a box, gives a resident their own notices of the last 7 days', async () => {
    const event = eventAs(UserRole.RESIDENT)
    notices.listMyNotices.mockResolvedValue([])

    await expect(list(event)).resolves.toEqual([])
    expect(notices.listMyNotices).toHaveBeenCalledExactlyOnceWith(
      event,
      'residente-id',
      new Date('2026-11-23T15:00:00Z'),
    )
    expect(notices.listSentNotices).not.toHaveBeenCalled()
  })

  it('refuses the sent box to whoever does not send notices', async () => {
    const event = eventAs(UserRole.RESIDENT, { path: `/api/notices?box=${NoticeBox.SENT}` })

    expect(await statusOf(list(event))).toBe(403)
    expect(notices.listSentNotices).not.toHaveBeenCalled()
  })

  it('gives a regional leader who also receives notices both boxes', async () => {
    notices.listMyNotices.mockResolvedValue([])
    notices.listSentNotices.mockResolvedValue(sent)

    const received = eventAs(UserRole.REGIONAL_LEADER, {
      path: `/api/notices?box=${NoticeBox.RECEIVED}`,
    })
    await expect(list(received)).resolves.toEqual([])
    expect(notices.listMyNotices).toHaveBeenCalledExactlyOnceWith(
      received,
      'lider_regional-id',
      new Date('2026-11-23T15:00:00Z'),
    )

    const sentBox = eventAs(UserRole.REGIONAL_LEADER, {
      path: `/api/notices?box=${NoticeBox.SENT}`,
    })
    await expect(list(sentBox)).resolves.toEqual(sent)
    expect(notices.listSentNotices).toHaveBeenCalledExactlyOnceWith(sentBox, 'lider_regional-id')
  })

  it('refuses a box that does not exist', async () => {
    expect(await statusOf(list(eventAs(UserRole.ADMIN, { path: '/api/notices?box=todos' })))).toBe(
      400,
    )
  })
})

describe('POST /api/notices/[id]/publish', () => {
  it('publishes where it is missing, as its sender', async () => {
    const event = eventAs(UserRole.ADMIN, { params: { id: NOTICE } })
    sending.publishNotice.mockResolvedValue({ posted: 1, projects: 2, threadless: 1 })

    await expect(publish(event)).resolves.toEqual({ posted: 1, projects: 2, threadless: 1 })
    expect(event.context.requirePermission).toHaveBeenCalledWith('notices:send')
    expect(sending.publishNotice).toHaveBeenCalledExactlyOnceWith(event, NOTICE, 'admin-id')
  })

  it('refuses a resident, and an id that is not one', async () => {
    expect(await statusOf(publish(eventAs(UserRole.RESIDENT, { params: { id: NOTICE } })))).toBe(
      403,
    )
    expect(await statusOf(publish(eventAs(UserRole.ADMIN, { params: { id: 'x' } })))).toBe(400)
    expect(sending.publishNotice).not.toHaveBeenCalled()
  })
})

describe('GET /api/notices/[id]/audio', () => {
  it('hands the audio to whoever the database lets read the notice, never kept anywhere', async () => {
    const event = eventAs(UserRole.RESIDENT, { params: { id: NOTICE } })
    const audio = new Blob(['voz'], { type: 'audio/webm' })
    notices.findNoticeAudioPath.mockResolvedValue(`${NOTICE}.webm`)
    notices.downloadNoticeAudio.mockResolvedValue(audio)

    await expect(audioOf(event)).resolves.toBe(audio)
    expect(event.context.requirePermission).toHaveBeenCalledWith('notices:read')
    expect(notices.downloadNoticeAudio).toHaveBeenCalledExactlyOnceWith(event, `${NOTICE}.webm`)
    expect(setResponseHeader).toHaveBeenCalledWith(event, 'content-type', 'audio/webm')
    expect(setResponseHeader).toHaveBeenCalledWith(event, 'cache-control', 'private, no-store')
  })

  it('answers 404 when the notice is not theirs to read, or has no audio', async () => {
    notices.findNoticeAudioPath.mockResolvedValue(null)

    expect(await statusOf(audioOf(eventAs(UserRole.RESIDENT, { params: { id: NOTICE } })))).toBe(
      404,
    )
    expect(notices.downloadNoticeAudio).not.toHaveBeenCalled()
  })
})
