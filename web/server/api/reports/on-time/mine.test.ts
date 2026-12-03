import type { H3Event } from 'h3'
import type { AssignedSpan, MonthReport } from '~/features/ranking/types'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { isError } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReportMoment, ReportType } from '~/features/reports/types'
import { UserRole } from '~/types/user'
import mine from './mine.get'

// Reportes a tiempo, from the request to the repository. The database is a stand-in; the
// permission asked for, the identity used, the month read and the count are the real ones. The
// 403 of someone without the permission is `endpoints.guard.test.ts`; what the database lets each
// person read is `access.sql` (her own reports wherever she sent them from, block 47).

const repository = vi.hoisted(() => ({
  listMyAccountIds: vi.fn<typeof ReportsRepository.listMyAccountIds>(),
  listMyMonthAssignments: vi.fn<typeof ReportsRepository.listMyMonthAssignments>(),
  listMyMonthReports: vi.fn<typeof ReportsRepository.listMyMonthReports>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

let query: Record<string, unknown> = {}
vi.stubGlobal('getQuery', () => query)

const ANA = '00000000-0000-4000-8000-00000000000a'
const BETO = '00000000-0000-4000-8000-00000000000b'
const OLD_PHONE = '00000000-0000-4000-8000-0000000000a1'

const SINCE_NOVEMBER: AssignedSpan = {
  from: '2026-11-20T13:00:00+00:00',
  until: null,
  realProject: true,
}

const report = (date: string, moment: ReportMoment, type = ReportType.SITE): MonthReport => ({
  date,
  moment,
  type,
  realProject: true,
  heard: true,
})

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
  // Wednesday 2 December 2026, 4 p.m. in Bogotá.
  vi.useFakeTimers({ now: new Date('2026-12-02T16:00:00-05:00') })
  repository.listMyAccountIds.mockReset().mockResolvedValue([ANA, OLD_PHONE])
  repository.listMyMonthAssignments.mockReset().mockResolvedValue([SINCE_NOVEMBER])
  repository.listMyMonthReports.mockReset().mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/reports/on-time/mine', () => {
  it('asks for the permission to report, and counts the month from her own rows', async () => {
    repository.listMyMonthReports.mockResolvedValue([
      report('2026-12-01', ReportMoment.MORNING),
      report('2026-12-01', ReportMoment.MIDDAY),
      report('2026-12-01', ReportMoment.AFTERNOON),
      report('2026-12-02', ReportMoment.MIDDAY),
    ])
    const event = eventAs(ANA)

    // Tuesday's three and Wednesday's midday on time; Wednesday's morning missed; its afternoon in progress.
    await expect(mine(event)).resolves.toEqual({ month: '2026-12', onTime: 4, expected: 5 })
    expect(event.context.requirePermission).toHaveBeenCalledWith('reports:create')
  })

  it('whose numbers comes from the session — every account of hers —, never from the request', async () => {
    query = { userId: BETO, author_id: BETO, user: BETO, person: BETO }

    await mine(eventAs(ANA))

    for (const read of [repository.listMyMonthAssignments, repository.listMyMonthReports]) {
      expect(read).toHaveBeenCalledTimes(1)
      expect(read.mock.calls[0]?.[1]).toEqual([ANA, OLD_PHONE])
      expect(JSON.stringify(read.mock.calls[0]?.slice(1))).not.toContain(BETO)
    }
  })

  it('without a month, this one in Bogotá — even when it is already next year in UTC', async () => {
    vi.setSystemTime(new Date('2026-12-31T23:30:00-05:00'))

    await expect(mine(eventAs(ANA))).resolves.toMatchObject({ month: '2026-12' })
    expect(repository.listMyMonthReports.mock.calls[0]?.[2]).toBe('2026-12')
  })

  it('the month asked for, when one is', async () => {
    query = { month: '2026-11' }

    await expect(mine(eventAs(ANA))).resolves.toMatchObject({ month: '2026-11' })
    expect(repository.listMyMonthAssignments.mock.calls[0]?.[2]).toBe('2026-11')
    expect(repository.listMyMonthReports.mock.calls[0]?.[2]).toBe('2026-11')
  })

  it.each(['2026-13', '2026-1', '2026-12-01', 'diciembre', ''])(
    'refuses the month «%s»',
    async (month) => {
      query = { month }

      await expect(mine(eventAs(ANA))).rejects.toSatisfy(
        (err: unknown) => isError(err) && err.statusCode === 400,
      )
      expect(repository.listMyMonthReports).not.toHaveBeenCalled()
    },
  )

  it('counts the windows of the report her role sends: the SST’s morning and afternoon', async () => {
    repository.listMyMonthReports.mockResolvedValue([
      report('2026-12-01', ReportMoment.MORNING, ReportType.SAFETY),
      report('2026-12-01', ReportMoment.AFTERNOON, ReportType.SAFETY),
    ])

    await expect(mine(eventAs(ANA, UserRole.SAFETY_OFFICER))).resolves.toEqual({
      month: '2026-12',
      onTime: 2,
      expected: 3,
    })
  })

  it('without a session there is nobody to count for', async () => {
    const event = { context: { requirePermission: vi.fn(), params: {} } } as unknown as H3Event

    await expect(mine(event)).rejects.toSatisfy(
      (err: unknown) => isError(err) && err.statusCode === 401,
    )
    expect(repository.listMyMonthReports).not.toHaveBeenCalled()
  })
})
