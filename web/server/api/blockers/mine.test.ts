import type { H3Event } from 'h3'
import type { Page } from '~/features/assignments/types'
import type { MyBlocker } from '~/features/reports/types'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BlockerStatus, VarianceReason } from '~/features/reports/types'
import { UserRole } from '~/types/user'
import mine from './mine.get'

// What became of what a person asked for, from the request to the repository.
// The database is a stand-in; the permission asked for, the identity used and
// the page read are the real ones. The 403 of someone without the permission is
// `endpoints.guard.test.ts`, and what the database lets each person read is
// `access.sql` (block 152).

const repository = vi.hoisted(() => ({
  listMyAccountIds: vi.fn<typeof ReportsRepository.listMyAccountIds>(),
  listMyBlockers: vi.fn<typeof ReportsRepository.listMyBlockers>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

let query: Record<string, unknown> = {}
vi.stubGlobal('getQuery', () => query)

const ANA = '00000000-0000-4000-8000-00000000000a'
const BETO = '00000000-0000-4000-8000-00000000000b'
const OLD_PHONE = '00000000-0000-4000-8000-0000000000a1'

const PAGE: Page<MyBlocker> = {
  items: [
    {
      id: '30000000-0000-4000-8000-000000000001',
      description: 'Falta cable de 35 mm',
      category: VarianceReason.MATERIALS,
      status: BlockerStatus.CLOSED,
      openedAt: '2026-12-01T12:10:00+00:00',
      closedAt: '2026-12-02T22:00:00+00:00',
      closedByName: 'Ana Residente',
    },
  ],
  hasMore: false,
}

function eventAs(id: string, role = UserRole.RESIDENT) {
  return {
    context: {
      requirePermission: vi.fn(),
      user: { id, role },
      accessToken: 'token',
      params: {},
    },
  } as unknown as H3Event & { context: { requirePermission: ReturnType<typeof vi.fn> } }
}

beforeEach(() => {
  query = {}
  repository.listMyAccountIds.mockReset().mockResolvedValue([ANA, OLD_PHONE])
  repository.listMyBlockers.mockReset()
  repository.listMyBlockers.mockResolvedValue(PAGE)
})

describe('GET /api/blockers/mine', () => {
  it('asks for the permission to report, and answers the page from the repository', async () => {
    const event = eventAs(ANA)

    await expect(mine(event)).resolves.toEqual(PAGE)
    expect(event.context.requirePermission).toHaveBeenCalledWith('reports:create')
  })

  it('a closed one says who closed it', async () => {
    const answer = await mine(eventAs(ANA))

    expect(answer.items[0]).toMatchObject({
      status: BlockerStatus.CLOSED,
      closedByName: 'Ana Residente',
    })
  })

  it('whose blockers comes from the session, never from the request', async () => {
    query = { userId: BETO, opened_by: BETO, user: BETO, owner: BETO }

    await mine(eventAs(ANA))

    expect(repository.listMyBlockers).toHaveBeenCalledTimes(1)
    expect(repository.listMyBlockers.mock.calls[0]?.[1]).toEqual([ANA, OLD_PHONE])
    expect(JSON.stringify(repository.listMyBlockers.mock.calls[0]?.slice(1))).not.toContain(BETO)
  })

  it('reads the first page when none is named, and the page asked for', async () => {
    await mine(eventAs(ANA))
    query = { page: '3' }
    await mine(eventAs(ANA))

    expect(repository.listMyBlockers.mock.calls.map(([, , page]) => page)).toEqual([1, 3])
  })

  it.each(['0', '-1', '1.5', 'dos'])('refuses the page %s', async (page) => {
    query = { page }

    await expect(mine(eventAs(ANA))).rejects.toSatisfy(
      (err: unknown) => isError(err) && err.statusCode === 400,
    )
    expect(repository.listMyBlockers).not.toHaveBeenCalled()
  })

  it('without a session there is nobody to answer for', async () => {
    const event = { context: { requirePermission: vi.fn(), params: {} } } as unknown as H3Event

    await expect(mine(event)).rejects.toSatisfy(
      (err: unknown) => isError(err) && err.statusCode === 401,
    )
    expect(repository.listMyBlockers).not.toHaveBeenCalled()
  })
})
