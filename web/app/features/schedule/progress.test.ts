import type { SolarversoProject } from '~/features/schedule/types'
import { describe, expect, it } from 'vitest'
import { MilestoneStatus } from '~/features/schedule/types'
import { isCalendarDay, milestoneStatus, mostBehindFirst, ON_TRACK_TOLERANCE_POINTS, scheduleOf } from './progress'

function snapshot(overrides: Partial<SolarversoProject> = {}): SolarversoProject {
  return {
    id: 197,
    name: 'Magangué Occidente',
    code: '0054',
    discordThreadId: null,
    site: null,
    state: 'Construcción',
    phase: null,
    progress: 73.75,
    fpoSchedule: null,
    fpoContract: null,
    contractDelayDays: null,
    nextMilestone: null,
    supplies: [],
    pendingProcedures: [],
    ...overrides,
  }
}

const milestone = (
  progress: number | null,
  expectedProgress: number | null,
  name = 'Hincado',
  detailed = false,
) => ({
  name,
  progress,
  expectedProgress,
  plannedEnd: detailed ? '2026-12-10' : null,
  projectedEnd: detailed ? '2027-01-05' : null,
  isDelayed: detailed,
})

describe('milestoneStatus', () => {
  it('is on track within the tolerance, on both sides and at its edge', () => {
    const edge = ON_TRACK_TOLERANCE_POINTS
    expect(milestoneStatus(50, 50)).toBe(MilestoneStatus.ON_TRACK)
    expect(milestoneStatus(50 + edge, 50)).toBe(MilestoneStatus.ON_TRACK)
    expect(milestoneStatus(50 - edge, 50)).toBe(MilestoneStatus.ON_TRACK)
  })

  it('is ahead or behind only past the tolerance', () => {
    expect(milestoneStatus(54, 50)).toBe(MilestoneStatus.AHEAD)
    expect(milestoneStatus(46, 50)).toBe(MilestoneStatus.BEHIND)
    expect(milestoneStatus(50.5 + ON_TRACK_TOLERANCE_POINTS, 50)).toBe(MilestoneStatus.AHEAD)
  })

  it('never says behind (or ahead) without a plan to compare against', () => {
    expect(milestoneStatus(0, null)).toBe(MilestoneStatus.NO_PLAN)
    expect(milestoneStatus(null, 80)).toBe(MilestoneStatus.NO_PLAN)
    expect(milestoneStatus(null, null)).toBe(MilestoneStatus.NO_PLAN)
  })

  it('takes 0 done against a plan for what it is: behind', () => {
    expect(milestoneStatus(0, 40)).toBe(MilestoneStatus.BEHIND)
  })
})

describe('mostBehindFirst', () => {
  const of = (name: string, progress: number | null, expected: number | null) => ({
    name,
    progress,
    expected,
    delta: progress !== null && expected !== null ? progress - expected : null,
    status: milestoneStatus(progress, expected),
    plannedEnd: null,
    projectedEnd: null,
    delayed: false,
  })

  it('puts the most behind first, then the on track, then the ahead, and the ones without a plan last', () => {
    const sorted = mostBehindFirst([
      of('Montaje', 55, 50),
      of('Sin plan', 10, null),
      of('Hincado', 80, 60),
      of('Cableado', 20, 60),
      of('Estructura', 49, 50),
    ])
    expect(sorted.map((m) => m.name)).toEqual(['Cableado', 'Estructura', 'Montaje', 'Hincado', 'Sin plan'])
  })

  it('does not change the list it is given', () => {
    const list = [of('A', 90, 10), of('B', 0, 10)]
    mostBehindFirst(list)
    expect(list.map((m) => m.name)).toEqual(['A', 'B'])
  })
})

const REPORT = {
  plannedOperationDate: '2027-03-04',
  progress: 32.5,
  activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
  supplies: [{ name: 'Paneles', text: 'En zona franca, llegada al proyecto 2026-12-04' }],
}

describe('scheduleOf', () => {
  const SYNCED = '2026-12-02T09:00:00+00:00'

  it('maps the progress and the milestone Solarverso gave, with its delta and status', () => {
    const schedule = scheduleOf('p1', snapshot({ nextMilestone: milestone(40, 60, 'Hincado', true) }), SYNCED, null)
    expect(schedule).toEqual({
      projectId: 'p1',
      progress: 73.75,
      syncedAt: SYNCED,
      milestones: [
        {
          name: 'Hincado',
          progress: 40,
          expected: 60,
          delta: -20,
          status: MilestoneStatus.BEHIND,
          plannedEnd: '2026-12-10',
          projectedEnd: '2027-01-05',
          delayed: true,
        },
      ],
      activities: [],
      plannedOperationDate: null,
      supplies: [],
    })
  })

  it('a milestone without an expected value has no delta and is no_plan', () => {
    const [only] = scheduleOf('p1', snapshot({ nextMilestone: milestone(40, null) }), SYNCED, null).milestones
    expect(only).toMatchObject({ delta: null, status: MilestoneStatus.NO_PLAN })
  })

  it('has no milestones when Solarverso named none, and keeps the obra progress', () => {
    expect(scheduleOf('p1', snapshot(), SYNCED, null)).toMatchObject({ progress: 73.75, milestones: [] })
  })

  it('an obra with no copy yet has nothing and no date', () => {
    expect(scheduleOf('p1', null, null, null)).toEqual({
      projectId: 'p1',
      progress: null,
      milestones: [],
      activities: [],
      plannedOperationDate: null,
      supplies: [],
      syncedAt: null,
    })
  })

  it('puts the report beside the milestone, and dates the whole by the older of the two reads', () => {
    const schedule = scheduleOf('p1', snapshot({ nextMilestone: milestone(40, 60) }), SYNCED, {
      report: REPORT,
      readAt: '2026-11-30T09:00:00+00:00',
    })
    expect(schedule).toMatchObject({
      activities: REPORT.activities,
      supplies: REPORT.supplies,
      plannedOperationDate: '2027-03-04',
      syncedAt: '2026-11-30T09:00:00+00:00',
    })
    expect(
      scheduleOf('p1', snapshot(), SYNCED, { report: REPORT, readAt: '2026-12-02T10:00:00+00:00' }).syncedAt,
    ).toBe(SYNCED)
  })

  it('a report without the copy of the projects still says its activities, with its own date', () => {
    const schedule = scheduleOf('p1', null, null, { report: REPORT, readAt: SYNCED })
    expect(schedule).toMatchObject({ progress: 32.5, milestones: [], syncedAt: SYNCED })
    expect(schedule.activities).toHaveLength(1)
  })
})

describe('isCalendarDay', () => {
  it.each([
    ['2026-12-04', true],
    ['2028-02-29', true],
    ['2026-02-29', false],
    ['2026-02-30', false],
    ['2026-13-45', false],
    ['2026-00-10', false],
    ['2026-12-4', false],
    ['2026-12-04T10:00', false],
    ['', false],
  ])('%j is %s', (value, expected) => {
    expect(isCalendarDay(value)).toBe(expected)
  })
})
