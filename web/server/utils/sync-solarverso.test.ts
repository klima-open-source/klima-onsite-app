import type { H3Event } from 'h3'
import type { SolarversoProject } from '~/features/schedule/types'
import type * as Repository from '~~/server/utils/reports-repository'
import type * as Solarverso from '~~/server/utils/solarverso'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { syncSolarverso } from '~~/server/utils/sync-solarverso'

const repository = vi.hoisted(() => ({
  applySolarversoSync: vi.fn<typeof Repository.applySolarversoSync>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const solarverso = vi.hoisted(() => ({
  listSolarversoProjects: vi.fn<typeof Solarverso.listSolarversoProjects>(),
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

    expect(result).toEqual({ updated: 2, added: 0 })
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
