import type { H3Event, MultiPartData } from 'h3'
import type * as AfterResponse from '~~/server/utils/after-response'
import type * as Repository from '~~/server/utils/inventory-repository'
import type * as Review from '~~/server/utils/inventory-review'
import type * as Sync from '~~/server/utils/inventory-sync'
import type * as Reports from '~~/server/utils/reports-repository'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserRole } from '~/types/user'
import { apiError } from '~~/server/utils/api-error'
import balances from './balances.get'
import confirmations from './confirmations.post'
import dictations from './dictations.post'
import reopen from './movements/[id]/reopen.post'
import movements from './movements.get'
import proposals from './proposals.get'
import sync from './sync.get'

// What the routes of the spoken inventory ask of the caller and do with what she sends: the permission each needs, that
// the obra is hers and never the request's, that an id of someone else's is refused, that a dictation is read before the
// answer and the platform is told only after it, and that nothing the platform does can fail a confirmation.

const repository = vi.hoisted(() => ({
  findMyProject: vi.fn<typeof Repository.findMyProject>(),
  findDictation: vi.fn<typeof Repository.findDictation>(),
  createDictation: vi.fn<typeof Repository.createDictation>(),
  listProposals: vi.fn<typeof Repository.listProposals>(),
  applyConfirmation: vi.fn<typeof Repository.applyConfirmation>(),
  listDayMovements: vi.fn<typeof Repository.listDayMovements>(),
  listBalances: vi.fn<typeof Repository.listBalances>(),
  listSyncRows: vi.fn<typeof Repository.listSyncRows>(),
  reopenPush: vi.fn<typeof Repository.reopenPush>(),
}))
vi.mock('~~/server/utils/inventory-repository', () => repository)

const reports = vi.hoisted(() => ({ listMyAccountIds: vi.fn<typeof Reports.listMyAccountIds>() }))
vi.mock('~~/server/utils/reports-repository', () => reports)

const review = vi.hoisted(() => ({ readDictation: vi.fn<typeof Review.readDictation>() }))
vi.mock('~~/server/utils/inventory-review', () => review)

const syncing = vi.hoisted(() => ({ pushPendingMovements: vi.fn<typeof Sync.pushPendingMovements>() }))
vi.mock('~~/server/utils/inventory-sync', () => syncing)

const after = vi.hoisted(() => ({ afterResponse: vi.fn<typeof AfterResponse.afterResponse>() }))
vi.mock('~~/server/utils/after-response', () => after)

let parts: MultiPartData[] = []
let body: unknown = null
let query: Record<string, string> = {}
vi.stubGlobal('readMultipartFormData', async () => parts)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getQuery', () => query)
const status = vi.fn()
vi.stubGlobal('setResponseStatus', status)

const PROJECT = { projectId: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', projectCode: '0054', projectName: 'Magangué' }
const DICTATION = '50000000-0000-4000-8000-000000000001'
const MOVEMENT = '60000000-0000-4000-8000-000000000001'

const field = (name: string, value: string): MultiPartData => ({ name, data: Buffer.from(value) })
const audio = (type = 'audio/mp4', bytes = 10): MultiPartData => ({
  name: 'file',
  type,
  filename: 'x.m4a',
  data: Buffer.alloc(bytes, 1),
})

function eventFor(role: UserRole = UserRole.STOREKEEPER) {
  const requirePermission = vi.fn()
  const event = {
    context: { requirePermission, user: { id: 'cuenta-1', role }, accessToken: 'token' },
  } as unknown as H3Event
  return { event, requirePermission }
}

const run = (handler: unknown, event: H3Event) => (handler as (e: H3Event) => Promise<unknown>)(event)

beforeEach(() => {
  vi.resetAllMocks()
  parts = [field('id', DICTATION), field('spokenAt', '2026-12-03T15:00:00.000Z'), audio()]
  body = null
  query = {}
  repository.findMyProject.mockResolvedValue(PROJECT)
  repository.findDictation.mockResolvedValue(null)
  repository.createDictation.mockResolvedValue(undefined)
  repository.applyConfirmation.mockResolvedValue([MOVEMENT])
  reports.listMyAccountIds.mockResolvedValue(['cuenta-1'])
  review.readDictation.mockResolvedValue(undefined)
})

describe('a dictation', () => {
  it('asks for inventory:record, stores it in the caller\'s own obra, reads it, and answers 204', async () => {
    const { event, requirePermission } = eventFor()

    await expect(run(dictations, event)).resolves.toBeNull()

    expect(requirePermission).toHaveBeenCalledWith('inventory:record')
    expect(repository.findMyProject).toHaveBeenCalledWith(event, 'cuenta-1')
    expect(repository.createDictation).toHaveBeenCalledWith(event, {
      id: DICTATION,
      projectId: PROJECT.projectId,
      spokenAt: '2026-12-03T15:00:00.000Z',
    })
    expect(review.readDictation).toHaveBeenCalledWith(
      event,
      { id: DICTATION, projectName: '0054 Magangué', spokenOn: '2026-12-03' },
      expect.any(Blob),
    )
    expect(status).toHaveBeenCalledWith(event, 204)
  })

  it('the obra is never one the request names', async () => {
    parts.push(field('projectId', '10000000-0000-4000-8000-000000000009'))
    const { event } = eventFor()

    await run(dictations, event)

    expect(repository.createDictation.mock.calls[0]?.[1].projectId).toBe(PROJECT.projectId)
  })

  it('the same dictation sent again is read again but stored once', async () => {
    repository.findDictation.mockResolvedValue({ id: DICTATION, projectId: PROJECT.projectId, createdBy: 'cuenta-1', transcript: null, readAt: null })
    const { event } = eventFor()

    await run(dictations, event)

    expect(repository.createDictation).not.toHaveBeenCalled()
    expect(review.readDictation).toHaveBeenCalledTimes(1)
  })

  it('an id that is someone else\'s looks like one that does not exist: it is not stored, and the read finds nothing', async () => {
    repository.findDictation.mockResolvedValue(null)
    review.readDictation.mockRejectedValue(apiError('NOT_FOUND', 'La grabación aún no está guardada.'))
    const { event } = eventFor()

    await expect(run(dictations, event)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('a person with no obra is refused', async () => {
    repository.findMyProject.mockResolvedValue(null)
    const { event } = eventFor()

    await expect(run(dictations, event)).rejects.toMatchObject({ statusCode: 403 })
  })

  it.each([
    ['no file', () => [field('id', DICTATION), field('spokenAt', '2026-12-03T15:00:00.000Z')]],
    ['an empty file', () => [field('id', DICTATION), field('spokenAt', '2026-12-03T15:00:00.000Z'), audio('audio/mp4', 0)]],
    ['a photo as the file', () => [field('id', DICTATION), field('spokenAt', '2026-12-03T15:00:00.000Z'), audio('image/jpeg')]],
    ['a file that is too big', () => [field('id', DICTATION), field('spokenAt', '2026-12-03T15:00:00.000Z'), audio('audio/mp4', 6 * 1024 * 1024)]],
    ['an id that is not one', () => [field('id', 'uno'), field('spokenAt', '2026-12-03T15:00:00.000Z'), audio()]],
    ['a date that is not one', () => [field('id', DICTATION), field('spokenAt', 'ayer'), audio()]],
  ])('refuses %s with a 400', async (_name, make) => {
    parts = make()
    const { event } = eventFor()

    await expect(run(dictations, event)).rejects.toMatchObject({ statusCode: 400 })
    expect(repository.createDictation).not.toHaveBeenCalled()
  })

  it('moves the time the phone said by the error of its clock', async () => {
    parts = [
      field('id', DICTATION),
      field('spokenAt', '2026-12-03T15:00:00.000Z'),
      field('clientNow', '2020-01-01T00:00:00.000Z'),
      audio(),
    ]
    const { event } = eventFor()

    await run(dictations, event)

    const spokenAt = repository.createDictation.mock.calls[0]?.[1].spokenAt ?? ''
    expect(new Date(spokenAt).getTime()).toBeGreaterThan(new Date('2026-12-03T15:00:00.000Z').getTime())
  })
})

describe('the proposals', () => {
  it('are asked for by person, with inventory:record', async () => {
    repository.listProposals.mockResolvedValue({ proposals: [], unreadDictations: 1, unreadableDictations: 0 })
    const { event, requirePermission } = eventFor()

    await expect(run(proposals, event)).resolves.toEqual({ proposals: [], unreadDictations: 1, unreadableDictations: 0 })
    expect(requirePermission).toHaveBeenCalledWith('inventory:record')
    expect(repository.listProposals).toHaveBeenCalledWith(event, ['cuenta-1'])
  })
})

describe('«Guardar»', () => {
  const kept = {
    id: MOVEMENT, kind: 'salida', adjustDirection: null, itemName: 'Paneles', quantity: 12, unit: 'unidad', unitOther: null, place: 'mesa 3',
  }

  it('applies what she kept and discarded, answers 204, and tells the platform only after the answer', async () => {
    body = { confirm: [kept], discard: ['60000000-0000-4000-8000-000000000002'] }
    const { event, requirePermission } = eventFor()

    await expect(run(confirmations, event)).resolves.toBeNull()

    expect(requirePermission).toHaveBeenCalledWith('inventory:record')
    expect(repository.applyConfirmation).toHaveBeenCalledWith(event, {
      confirm: [expect.objectContaining({ id: MOVEMENT, quantity: 12 })],
      discard: ['60000000-0000-4000-8000-000000000002'],
    })
    expect(after.afterResponse).toHaveBeenCalledTimes(1)
    expect(syncing.pushPendingMovements).toHaveBeenCalledWith(event)
    expect(status).toHaveBeenCalledWith(event, 204)
  })

  it('discarding alone does not call the platform', async () => {
    body = { discard: ['60000000-0000-4000-8000-000000000002'] }
    const { event } = eventFor()

    await run(confirmations, event)

    expect(after.afterResponse).not.toHaveBeenCalled()
  })

  it('a failure of the platform cannot fail the confirmation: it is handed to afterResponse, never awaited', async () => {
    body = { confirm: [kept] }
    syncing.pushPendingMovements.mockRejectedValue(new Error('plataforma caída'))
    const { event } = eventFor()

    await expect(run(confirmations, event)).resolves.toBeNull()
    expect(after.afterResponse).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a proposal with no number', { confirm: [{ ...kept, quantity: undefined }] }],
    ['a number that is zero', { confirm: [{ ...kept, quantity: 0 }] }],
    ['a number that is negative', { confirm: [{ ...kept, quantity: -2 }] }],
    ['a number with four decimals', { confirm: [{ ...kept, quantity: 1.0001 }] }],
    ['an unknown kind', { confirm: [{ ...kept, kind: 'prestamo' }] }],
    ['an adjustment with no direction', { confirm: [{ ...kept, kind: 'ajuste' }] }],
    ['a direction on something that is not an adjustment', { confirm: [{ ...kept, adjustDirection: 'suma' }] }],
    ['a unit of its own with no words', { confirm: [{ ...kept, unit: 'otro' }] }],
    ['words for a unit that is in the set', { confirm: [{ ...kept, unitOther: 'cuñete' }] }],
    ['an item with nothing in it', { confirm: [{ ...kept, itemName: '   ' }] }],
    ['a place that is too long', { confirm: [{ ...kept, place: 'm'.repeat(81) }] }],
    ['nothing to save', { confirm: [], discard: [] }],
    ['an id that is not one', { discard: ['uno'] }],
    ['no body', null],
  ])('refuses %s with a 400, and saves nothing', async (_name, request) => {
    body = request
    const { event } = eventFor()

    await expect(run(confirmations, event)).rejects.toMatchObject({ statusCode: 400 })
    expect(repository.applyConfirmation).not.toHaveBeenCalled()
  })
})

describe('what the person reads', () => {
  it('today\'s movements are her obra\'s, a page at a time, with inventory:read', async () => {
    repository.listDayMovements.mockResolvedValue({ items: [], hasMore: false })
    query = { limit: '10', offset: '20' }
    const { event, requirePermission } = eventFor()

    await run(movements, event)

    expect(requirePermission).toHaveBeenCalledWith('inventory:read')
    expect(repository.listDayMovements).toHaveBeenCalledWith(event, PROJECT.projectId, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), {
      limit: 10,
      offset: 20,
    })
  })

  it('a page is never more than the cap, and a person with no obra reads nothing', async () => {
    query = { limit: '5000' }
    const { event } = eventFor()
    await expect(run(movements, event)).rejects.toMatchObject({ statusCode: 400 })

    query = {}
    repository.findMyProject.mockResolvedValue(null)
    await expect(run(balances, event)).rejects.toMatchObject({ statusCode: 403 })
  })

  it('the balances are her obra\'s', async () => {
    repository.listBalances.mockResolvedValue({ items: [], hasMore: false })
    const { event, requirePermission } = eventFor(UserRole.SAFETY_OFFICER)

    await run(balances, event)

    expect(requirePermission).toHaveBeenCalledWith('inventory:read')
    expect(repository.listBalances).toHaveBeenCalledWith(event, PROJECT.projectId, { limit: 30, offset: 0 })
  })
})

describe('the office\'s list', () => {
  it('asks for inventory:sync, and «sin enviar» is a filter of the list', async () => {
    repository.listSyncRows.mockResolvedValue({ items: [], hasMore: false })
    query = { unsent: 'true' }
    const { event, requirePermission } = eventFor(UserRole.ADMIN)

    await run(sync, event)

    expect(requirePermission).toHaveBeenCalledWith('inventory:sync')
    expect(repository.listSyncRows).toHaveBeenCalledWith(event, { unsent: true, limit: 30, offset: 0 })
  })

  it('is not an unsent filter by default', async () => {
    repository.listSyncRows.mockResolvedValue({ items: [], hasMore: false })
    const { event } = eventFor(UserRole.ADMIN)

    await run(sync, event)

    expect(repository.listSyncRows.mock.calls[0]?.[1].unsent).toBe(false)
  })
})

describe('«Reintentar»', () => {
  it('an admin reopens a failed hand-off, and the answer is 204', async () => {
    repository.reopenPush.mockResolvedValue(true)
    const { event, requirePermission } = eventFor(UserRole.ADMIN)
    ;(event.context as { params?: Record<string, string> }).params = { id: MOVEMENT }

    await expect(run(reopen, event)).resolves.toBeNull()

    expect(requirePermission).toHaveBeenCalledWith('inventory:sync')
    expect(repository.reopenPush).toHaveBeenCalledWith(event, MOVEMENT)
    expect(status).toHaveBeenCalledWith(event, 204)
  })

  it('says there is nothing to reopen when the movement is not a failed one', async () => {
    repository.reopenPush.mockResolvedValue(false)
    const { event } = eventFor(UserRole.ADMIN)
    ;(event.context as { params?: Record<string, string> }).params = { id: MOVEMENT }

    await expect(run(reopen, event)).rejects.toMatchObject({ statusCode: 409 })
  })

  it('an id that is not one is refused', async () => {
    const { event } = eventFor(UserRole.ADMIN)
    ;(event.context as { params?: Record<string, string> }).params = { id: 'uno' }

    await expect(run(reopen, event)).rejects.toMatchObject({ statusCode: 400 })
  })
})
