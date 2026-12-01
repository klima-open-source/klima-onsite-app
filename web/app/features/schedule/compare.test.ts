import type { FieldStatus, SolarversoProject } from '~/features/schedule/types'
import { describe, expect, it } from 'vitest'
import { ScheduleAlertKind } from '~/features/schedule/types'
import { alertsFor, compareSchedule, overdueSupplies } from './compare'

const TODAY = '2026-11-29'

function board(overrides: Partial<FieldStatus> = {}): FieldStatus {
  return {
    projectId: 'p1',
    code: '0054',
    name: 'Magangué Occidente',
    openBlockers: 0,
    residents: 1,
    lastReportDate: '2026-11-28',
    solarversoId: 197,
    ...overrides,
  }
}

// Shaped on what Solarverso answered for 0054 on 2026-11-29.
function solarverso(overrides: Partial<SolarversoProject> = {}): SolarversoProject {
  return {
    id: 197,
    name: 'Magangué Occidente',
    code: '0054',
    discordThreadId: '1384510618622758952',
    site: null,
    state: 'Construcción',
    phase: 'Instalación eléctrica',
    progress: 73.75,
    fpoSchedule: '2027-02-25',
    fpoContract: '2026-09-16',
    contractDelayDays: null,
    nextMilestone: null,
    supplies: [],
    pendingProcedures: [],
    ...overrides,
  }
}

const kinds = (alerts: { kind: ScheduleAlertKind }[]) => alerts.map((alert) => alert.kind)

describe('overdueSupplies', () => {
  it('flags what was due on site and is not there, and nothing else', () => {
    const project = solarverso({
      supplies: [
        { product: 'tracker', state: 'Transporte a MGS', arrivalDate: '2026-10-02' },
        { product: 'inversores', state: 'En Campo', arrivalDate: '2026-09-02' },
        { product: 'paneles', state: 'Booking', arrivalDate: '2026-12-04' },
        { product: 'em', state: 'Pedido', arrivalDate: null },
      ],
    })

    expect(overdueSupplies(project, TODAY).map((supply) => supply.product)).toEqual(['tracker'])
  })
})

describe('alertsFor', () => {
  it('says nothing about a project that is reporting and on schedule', () => {
    expect(alertsFor(board(), solarverso(), TODAY)).toEqual([])
  })

  it('names the supply, its due date and where Solarverso still has it', () => {
    const alerts = alertsFor(
      board(),
      solarverso({
        supplies: [{ product: 'shelter', state: 'En zona franca', arrivalDate: '2026-10-30' }],
      }),
      TODAY,
    )

    expect(alerts).toEqual([
      {
        kind: ScheduleAlertKind.SUPPLY_OVERDUE,
        message: 'Shelter: debía llegar el 30/10/2026 y sigue en "En zona franca".',
      },
    ])
  })

  it('flags a project under construction that nobody reports on', () => {
    expect(
      kinds(alertsFor(board({ residents: 0, lastReportDate: null }), solarverso(), TODAY)),
    ).toEqual([ScheduleAlertKind.NO_RESIDENT])
  })

  it('flags reports that stopped, counting from the last one', () => {
    const [alert] = alertsFor(board({ lastReportDate: '2026-11-25' }), solarverso(), TODAY)

    expect(alert).toEqual({
      kind: ScheduleAlertKind.STALE_REPORTS,
      message: 'Sin reportes hace 4 días (último: 25/11/2026).',
    })
  })

  it('does not count yesterday as stale', () => {
    expect(alertsFor(board({ lastReportDate: '2026-11-28' }), solarverso(), TODAY)).toEqual([])
  })

  it('flags residents reporting on a project Solarverso considers finished', () => {
    expect(
      kinds(alertsFor(board(), solarverso({ state: 'Operación y Mantenimiento' }), TODAY)),
    ).toEqual([ScheduleAlertKind.STATE_MISMATCH])
  })

  it('flags a milestone past its date and short of its target', () => {
    const [alert] = alertsFor(
      board(),
      solarverso({
        nextMilestone: {
          name: 'ANTICIPO',
          progress: 80,
          expectedProgress: 100,
          plannedEnd: '2025-12-10T17:00:00Z',
          isDelayed: false,
        },
      }),
      TODAY,
    )

    // Solarverso itself says `is_delayed: false` here; the dates say otherwise.
    expect(alert?.message).toBe('Hito "ANTICIPO" al 80% de 100%, vencía el 10/12/2025.')
  })

  it('ignores a contract delay too short to matter', () => {
    expect(alertsFor(board(), solarverso({ contractDelayDays: 5 }), TODAY)).toEqual([])
    expect(kinds(alertsFor(board(), solarverso({ contractDelayDays: 162 }), TODAY))).toEqual([
      ScheduleAlertKind.CONTRACT_DELAY,
    ])
  })

  it('says nothing about links when Solarverso could not be read', () => {
    expect(alertsFor(board({ solarversoId: null }), null, TODAY, false)).toEqual([])
  })

  it('says when the project is not linked to Solarverso', () => {
    expect(kinds(alertsFor(board({ solarversoId: null }), null, TODAY))).toEqual([
      ScheduleAlertKind.NOT_LINKED,
    ])
  })
})

describe('compareSchedule', () => {
  it('lists the projects with most to look at first, and leaves out idle ones', () => {
    const rows = compareSchedule(
      [
        board({ projectId: 'a', code: '0054' }),
        board({ projectId: 'b', code: '0063', solarversoId: 2, lastReportDate: null }),
        // Neither assigned nor under construction: nothing to look at.
        board({
          projectId: 'c',
          code: '0012',
          solarversoId: 3,
          residents: 0,
          lastReportDate: null,
        }),
      ],
      new Map([
        [197, solarverso()],
        [2, solarverso({ id: 2, contractDelayDays: 90 })],
        [3, solarverso({ id: 3, state: 'Operación y Mantenimiento' })],
      ]),
      TODAY,
    )

    expect(rows.map((row) => [row.code, row.alerts.length])).toEqual([
      ['0063', 2],
      ['0054', 0],
    ])
  })
})
