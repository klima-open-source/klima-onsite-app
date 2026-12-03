import type { H3Event } from 'h3'
import type { SolarversoProject } from '~/features/schedule/types'
import type * as Repository from '~~/server/utils/reports-repository'
import type * as Solarverso from '~~/server/utils/solarverso'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
    const result = await syncSolarverso(event, 'robot-token')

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

    await syncSolarverso(event, 'robot-token')

    const [, items] = repository.applySolarversoSync.mock.calls[0]!
    expect(items).toEqual([expect.objectContaining({ code: '0091', underConstruction: false })])
  })

  it('operating farms go in a second call with the same session', async () => {
    const result = await syncSolarverso(event, 'robot-token')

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

    await expect(syncSolarverso(event, 'robot-token')).resolves.toEqual({ updated: 2, added: 0, farms: null })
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

  it('asks the report only of the targets the database named, with the same session, after the copy', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([5401])
    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)

    await syncSolarverso(event, 'robot-token')

    expect(repository.listSolarversoReportTargets).toHaveBeenCalledWith(event, 'robot-token')
    expect(solarverso.fetchSolarversoReport).toHaveBeenCalledTimes(1)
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

  it('a report that fails or is refused is logged as cronograma and skipped: the others go and the sync stands', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([1, 2, 3])
    solarverso.fetchSolarversoReport
      .mockRejectedValueOnce(Object.assign(new Error('403'), { response: { status: 403 } }))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(REPORT)

    const result = await syncSolarverso(event, 'robot-token')

    expect(result).toEqual({ updated: 2, added: 0, farms: { updated: 2, added: 1 } })
    expect(logger.error).toHaveBeenCalledWith('cronograma', expect.any(Error))
    expect(repository.applySolarversoReports.mock.calls[0]![1]).toEqual([{ solarversoId: 3, report: REPORT }])
  })

  it('sends nothing when no report came back, and never fails the sync when the database refuses them', async () => {
    repository.listSolarversoReportTargets.mockResolvedValue([1])
    solarverso.fetchSolarversoReport.mockResolvedValue(null)
    await syncSolarverso(event, 'robot-token')
    expect(repository.applySolarversoReports).not.toHaveBeenCalled()

    solarverso.fetchSolarversoReport.mockResolvedValue(REPORT)
    repository.applySolarversoReports.mockRejectedValue(new Error('db'))
    await expect(syncSolarverso(event, 'robot-token')).resolves.toMatchObject({ updated: 2 })
    expect(logger.error).toHaveBeenCalledWith('cronograma', expect.any(Error))
  })

  it('a database that cannot name the targets (migration not applied yet) does not fail the sync either', async () => {
    repository.listSolarversoReportTargets.mockRejectedValue(new Error('404'))
    await expect(syncSolarverso(event, 'robot-token')).resolves.toMatchObject({ updated: 2 })
    expect(solarverso.fetchSolarversoReport).not.toHaveBeenCalled()
  })
})
