import type { SolarversoProject } from '~/features/schedule/types'
import { describe, expect, it } from 'vitest'
import { MilestoneStatus } from '~/features/schedule/types'
import { milestoneStatus, mostBehindFirst, ON_TRACK_TOLERANCE_POINTS, scheduleOf } from './progress'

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

const milestone = (progress: number | null, expectedProgress: number | null, name = 'Hincado') => ({
  name,
  progress,
  expectedProgress,
  plannedEnd: null,
  isDelayed: false,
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

describe('scheduleOf', () => {
  const SYNCED = '2026-12-02T09:00:00+00:00'

  it('maps the progress and the milestone Solarverso gave, with its delta and status', () => {
    const schedule = scheduleOf('p1', snapshot({ nextMilestone: milestone(40, 60) }), SYNCED)
    expect(schedule).toEqual({
      projectId: 'p1',
      progress: 73.75,
      syncedAt: SYNCED,
      milestones: [{ name: 'Hincado', progress: 40, expected: 60, delta: -20, status: MilestoneStatus.BEHIND }],
    })
  })

  it('a milestone without an expected value has no delta and is no_plan', () => {
    const [only] = scheduleOf('p1', snapshot({ nextMilestone: milestone(40, null) }), SYNCED).milestones
    expect(only).toMatchObject({ delta: null, status: MilestoneStatus.NO_PLAN })
  })

  it('has no milestones when Solarverso named none, and keeps the obra progress', () => {
    expect(scheduleOf('p1', snapshot(), SYNCED)).toMatchObject({ progress: 73.75, milestones: [] })
  })

  it('an obra with no copy yet has nothing and no date', () => {
    expect(scheduleOf('p1', null, null)).toEqual({ projectId: 'p1', progress: null, milestones: [], syncedAt: null })
  })
})
