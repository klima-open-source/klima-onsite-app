import type { H3Event } from 'h3'
import type { SolarversoProject } from '~/features/schedule/types'
import type * as Repository from '~~/server/utils/reports-repository'
import type * as Solarverso from '~~/server/utils/solarverso'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { syncSolarverso } from '~~/server/utils/sync-solarverso'

const repository = vi.hoisted(() => ({
  applySolarversoSync: vi.fn<typeof Repository.applySolarversoSync>(),
  applyOperatingFarms: vi.fn<typeof Repository.applyOperatingFarms>(),
  listSolarversoReportTargets: vi.fn<typeof Repository.listSolarversoReportTargets>(),
  applySolarversoReports: vi.fn<typeof Repository.applySolarversoReports>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const solarverso = vi.hoisted(() => ({
  listSolarversoProjects: vi.fn<typeof Solarverso.listSolarversoProjects>(),
  fetchSolarversoReport: vi.fn<typeof Solarverso.fetchSolarversoReport>(),
  isSolarversoRefusal: (err: unknown) =>
    [401, 403].includes((err as { response?: { status?: number } }).response?.status ?? 0),
}))
vi.mock('~~/server/utils/solarverso', () => solarverso)

// Silenced: the failure case logs on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const event = {} as H3Event

const MAGANGUE: SolarversoProject = {
  id: 5401,
  name: 'Magangué Occidente',
  code: '0054',
  discordThreadId: '1384510618622758952',
  site: { latitude: 9.24, longitude: -74.75 },
  state: 'Construcción',
  phase: 'Obra civil',
  progress: 42.5,
  fpoSchedule: '2027-02-01',
  fpoContract: '2027-01-15',
  contractDelayDays: 17,
  nextMilestone: {
    name: 'Hincado',
    progress: 40,
    expectedProgress: 55,
    plannedEnd: '2026-12-10',
    isDelayed: true,
  },
  supplies: [{ product: 'paneles', state: 'En zona franca', arrivalDate: '2026-12-01' }],
  pendingProcedures: ['RETIE'],
}
const OPERATING: SolarversoProject = {
  ...MAGANGUE,
  id: 7002,
  code: '0071',
  name: 'En operación',
  state: 'Operación y Mantenimiento',
  discordThreadId: null,
  site: null,
}

beforeEach(() => {
  repository.applySolarversoSync.mockReset()
  repository.applySolarversoSync.mockResolvedValue({ updated: 2, added: 0 })
  repository.applyOperatingFarms.mockReset()
  repository.applyOperatingFarms.mockResolvedValue({ updated: 2, added: 1 })
  repository.listSolarversoReportTargets.mockReset()
  repository.listSolarversoReportTargets.mockResolvedValue([])
  repository.applySolarversoReports.mockReset()
  repository.applySolarversoReports.mockResolvedValue(0)
  solarverso.fetchSolarversoReport.mockReset()
  vi.mocked(logger.error).mockClear()
  solarverso.listSolarversoProjects.mockReset()
  solarverso.listSolarversoProjects.mockResolvedValue(
    new Map([
      [MAGANGUE.id, MAGANGUE],
      [OPERATING.id, OPERATING],
    ]),
  )
})

describe('syncSolarverso', () => {
  it('sends what the parser kept and nothing personal', async () => {
    const result = await syncSolarverso(event, 'robot-token', true)

    expect(result).toEqual({ updated: 2, added: 0, farms: { updated: 2, added: 1 } })
    const [, items, token] = repository.applySolarversoSync.mock.calls[0]!
    expect(token).toBe('robot-token')
    expect(items).toHaveLength(2)
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual([
        'code',
        'discordThreadId',
        'name',
        'site',
        'snapshot',
        'solarversoId',
        'underConstruction',
      ])
      expect(Object.keys(item.snapshot).sort()).toEqual(Object.keys(MAGANGUE).sort())
    }
    expect(items.map((item) => item.underConstruction)).toEqual([true, false])
    expect(items[0]).toMatchObject({
      solarversoId: 5401,
      code: '0054',
      discordThreadId: '1384510618622758952',
      site: { latitude: 9.24, longitude: -74.75 },
      snapshot: MAGANGUE,
    })
  })

  it('a farm whose phase is Operación goes as out of construction, even in state Construcción', async () => {
    const running: SolarversoProject = { ...MAGANGUE, id: 9101, code: '0091', phase: 'Operación' }
    solarverso.listSolarversoProjects.mockResolvedValue(new Map([[running.id, running]]))

    await syncSolarverso(event, 'robot-token', true)

    const [, items] = repository.applySolarversoSync.mock.calls[0]!
    expect(items).toEqual([expect.objectContaining({ code: '0091', underConstruction: false })])
  })

  it('operating farms go in a second call with the same session', async () => {
    const result = await syncSolarverso(event, 'robot-token', true)

    expect(result).toEqual({ updated: 2, added: 0, farms: { updated: 2, added: 1 } })
    expect(repository.applyOperatingFarms).toHaveBeenCalledTimes(1)
    const [, farms, token] = repository.applyOperatingFarms.mock.calls[0]!
    expect(token).toBe('robot-token')
    expect(farms.map((farm) => [farm.code, farm.inOperation])).toEqual([
      ['0054', false],
      ['0071', true],
    ])
    expect(Object.keys(farms[0]!).sort()).toEqual([
      'code',
      'discordThreadId',
      'inOperation',
      'name',
      'site',
      'snapshot',
      'solarversoId',
    ])
    expect(repository.applySolarversoSync.mock.invocationCallOrder[0]).toBeLessThan(
      repository.applyOperatingFarms.mock.invocationCallOrder[0]!,
    )
  })

  it('the second call failing leaves the first in place and is logged', async () => {
    const failure = new Error('timeout')
    repository.applyOperatingFarms.mockRejectedValue(failure)

    await expect(syncSolarverso(event, 'robot-token', true)).resolves.toEqual({ updated: 2, added: 0, farms: null })
    expect(logger.error).toHaveBeenCalledWith('solarverso', failure)
  })

  it('the first call failing never reaches the second', async () => {
    repository.applySolarversoSync.mockRejectedValue(new Error('boom'))

    await expect(syncSolarverso(event, 'robot-token')).rejects.toThrow('boom')
    expect(repository.applyOperatingFarms).not.toHaveBeenCalled()
  })

  it('runs as the signed-in user when no session is given', async () => {
    await syncSolarverso(event)

    expect(repository.applySolarversoSync.mock.calls[0]![2]).toBeUndefined()
  })

  it('leaves the database alone when Solarverso does not answer', async () => {
    solarverso.listSolarversoProjects.mockRejectedValue(new Error('timeout'))

    await expect(syncSolarverso(event, 'robot-token')).rejects.toMatchObject({ statusCode: 502 })
    expect(repository.applySolarversoSync).not.toHaveBeenCalled()
  })
})

describe('syncSolarverso: the project reports', () => {
  const REPORT = {
    plannedOperationDate: '2027-03-04',
    progress: 32.5,
    activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
    supplies: [{ name: 'Paneles', text: 'En zona franca, llegada al proyecto 2026-12-04' }],
  }
  const target = (solarversoId: number, previousActivities = 0) => ({ solarversoId, previousActivities })
  const refusal = () => Object.assign(new Error('403'), { response: { status: 403 } })
  const sent = () => repository.applySolarversoReports.mock.calls.flatMap(([, reports]) => reports.map((r) => r.solarversoId))

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('asks the report of the targets the database named, in its order, with the same session, after the copy', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(5401)])
    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)

    await syncSolarverso(event, 'robot-token', true)

    expect(repository.listSolarversoReportTargets).toHaveBeenCalledWith(event, 'robot-token')
    expect(solarverso.fetchSolarversoReport).toHaveBeenCalledWith(event, 5401)
    expect(repository.applySolarversoReports).toHaveBeenCalledWith(
      event,
      [{ solarversoId: 5401, report: REPORT }],
      'robot-token',
    )
    expect(repository.applySolarversoSync.mock.invocationCallOrder[0]).toBeLessThan(
      repository.listSolarversoReportTargets.mock.invocationCallOrder[0]!,
    )
  })

  it('without withReports (the admin\'s button) the project sync stands alone: no targets, no report, no write', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(1)])
    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)

    const result = await syncSolarverso(event)

    expect(result).toEqual({ updated: 2, added: 0, farms: { updated: 2, added: 1 } })
    expect(repository.listSolarversoReportTargets).not.toHaveBeenCalled()
    expect(solarverso.fetchSolarversoReport).not.toHaveBeenCalled()
    expect(repository.applySolarversoReports).not.toHaveBeenCalled()
  })

  it('keeps the order the database gave (oldest report first) when it calls', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(30), target(10), target(20)])
    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)

    await syncSolarverso(event, 'robot-token', true)

    expect(solarverso.fetchSolarversoReport.mock.calls.map(([, id]) => id)).toEqual([30, 10, 20])
  })

  it('never has more than three calls in flight', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue(Array.from({ length: 10 }, (_, i) => target(i + 1)))
    let inFlight = 0
    let most = 0
    solarverso.fetchSolarversoReport.mockImplementation(async () => {
      inFlight++
      most = Math.max(most, inFlight)
      await Promise.resolve()
      await Promise.resolve()
      inFlight--
      return REPORT
    })

    await syncSolarverso(event, 'robot-token', true)

    expect(most).toBe(3)
    expect(sent()).toHaveLength(10)
  })

  it('hands them over in batches as it goes, and the last ones at the end', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue(Array.from({ length: 7 }, (_, i) => target(i + 1)))
    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)

    await syncSolarverso(event, 'robot-token', true)

    expect(repository.applySolarversoReports.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(sent().toSorted((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('a slow Solarverso: stops calling at the budget, saves what it already has, and leaves the project sync as it was', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue(Array.from({ length: 30 }, (_, i) => target(i + 1)))
    solarverso.fetchSolarversoReport.mockImplementation(async () => {
      vi.advanceTimersByTime(30_000)
      return REPORT
    })

    const result = await syncSolarverso(event, 'robot-token', true)

    expect(result).toEqual({ updated: 2, added: 0, farms: { updated: 2, added: 1 } })
    expect(solarverso.fetchSolarversoReport.mock.calls.length).toBeLessThan(30)
    expect(solarverso.fetchSolarversoReport.mock.calls.length).toBeGreaterThan(0)
    expect(sent().length).toBe(solarverso.fetchSolarversoReport.mock.calls.length)
    expect(logger.error).toHaveBeenCalledWith('cronograma', expect.objectContaining({ message: expect.stringContaining('Out of time') }))
    expect(repository.applySolarversoSync).toHaveBeenCalledTimes(1)
  })

  it('the account refused: one attempt, one line in the log, nothing else asked', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(1), target(2), target(3), target(4)])
    solarverso.fetchSolarversoReport.mockRejectedValue(refusal())

    const result = await syncSolarverso(event, 'robot-token', true)

    expect(solarverso.fetchSolarversoReport).toHaveBeenCalledTimes(1)
    expect(vi.mocked(logger.error).mock.calls.filter(([scope]) => scope === 'cronograma')).toHaveLength(1)
    expect(repository.applySolarversoReports).not.toHaveBeenCalled()
    expect(result).toMatchObject({ updated: 2 })
  })

  it('a report that fails for another reason is logged and skipped: the others go', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(1), target(2), target(3)])
    solarverso.fetchSolarversoReport
      .mockRejectedValueOnce(Object.assign(new Error('404'), { response: { status: 404 } }))
      .mockResolvedValueOnce(REPORT)
      .mockResolvedValueOnce(REPORT)

    await syncSolarverso(event, 'robot-token', true)

    expect(solarverso.fetchSolarversoReport).toHaveBeenCalledTimes(3)
    expect(logger.error).toHaveBeenCalledWith('cronograma', expect.any(Error))
    expect(sent().toSorted()).toEqual([2, 3])
  })

  it('a report with nothing usable is not sent: the previous one and its date stay, and it is logged', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(1, 8)])
    solarverso.fetchSolarversoReport.mockResolvedValue(null)

    await syncSolarverso(event, 'robot-token', true)

    expect(repository.applySolarversoReports).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('cronograma', expect.any(Error))
  })

  it('a report that shrank to no activities when the obra had five or more is kept out; a small obra may', async () => {
    const supplyOnly = { ...REPORT, activities: [] }
    repository.listSolarversoReportTargets.mockResolvedValue([target(1, 5), target(2, 4), target(3, 0)])
    solarverso.fetchSolarversoReport.mockResolvedValue(supplyOnly)

    await syncSolarverso(event, 'robot-token', true)

    expect(sent().toSorted()).toEqual([2, 3])
    expect(logger.error).toHaveBeenCalledWith(
      'cronograma',
      expect.objectContaining({ message: expect.stringContaining('kept the previous') }),
    )
  })

  it('a database that refuses the batch, or cannot name the targets (migration not applied), never fails the sync', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([target(1)])
    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)
    repository.applySolarversoReports.mockRejectedValue(new Error('db'))
    await expect(syncSolarverso(event, 'robot-token', true)).resolves.toMatchObject({ updated: 2 })

    repository.listSolarversoReportTargets.mockRejectedValue(new Error('404'))
    solarverso.fetchSolarversoReport.mockClear()
    await expect(syncSolarverso(event, 'robot-token', true)).resolves.toMatchObject({ updated: 2 })
    expect(solarverso.fetchSolarversoReport).not.toHaveBeenCalled()
  })
})
