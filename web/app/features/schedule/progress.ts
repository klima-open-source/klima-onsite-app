import type {
  MilestoneProgress,
  ProjectSchedule,
  SolarversoMilestone,
  SolarversoProject,
  SolarversoReport,
} from '~/features/schedule/types'
import { MilestoneStatus } from '~/features/schedule/types'

/** Within this many points of the plan, either way, a milestone is on track. */
export const ON_TRACK_TOLERANCE_POINTS = 3

/** A copy of Solarverso older than this many days is said with its date, not as «the data». */
export const SCHEDULE_STALE_AFTER_DAYS = 3

/** A `YYYY-MM-DD` that exists in the calendar: `2026-13-45` and `2026-02-30` do not. */
export function isCalendarDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Sorts the most behind first; a milestone with nothing to compare goes after every one that has. */
const NO_DELTA_LAST = Number.POSITIVE_INFINITY

/** Where a milestone stands. Missing numbers never make a verdict: `NO_PLAN`. */
export function milestoneStatus(progress: number | null, expected: number | null): MilestoneStatus {
  if (progress === null || expected === null) return MilestoneStatus.NO_PLAN
  const delta = progress - expected
  if (delta > ON_TRACK_TOLERANCE_POINTS) return MilestoneStatus.AHEAD
  if (delta < -ON_TRACK_TOLERANCE_POINTS) return MilestoneStatus.BEHIND
  return MilestoneStatus.ON_TRACK
}

/** The milestones most behind first, the ones with nothing to compare last; equal ones keep their order. */
export function mostBehindFirst(milestones: readonly MilestoneProgress[]): MilestoneProgress[] {
  return [...milestones].sort((a, b) => (a.delta ?? NO_DELTA_LAST) - (b.delta ?? NO_DELTA_LAST))
}

function toMilestone(milestone: SolarversoMilestone): MilestoneProgress {
  const { progress, expectedProgress: expected } = milestone
  return {
    name: milestone.name,
    progress,
    expected,
    delta: progress !== null && expected !== null ? progress - expected : null,
    status: milestoneStatus(progress, expected),
    plannedEnd: milestone.plannedEnd,
    projectedEnd: milestone.projectedEnd ?? null,
    delayed: milestone.isDelayed,
  }
}

/** The report Solarverso gave for the obra, and when the app read it. */
export interface ReadReport {
  report: SolarversoReport
  readAt: string
}

/** The older of two instants: what is shown is only as fresh as its oldest part. */
function older(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b
}

/**
 * What the app keeps of Solarverso for an obra, as its schedule. The read of the projects gives the overall progress
 * and the milestone the obra is working on (`nextMilestone`); the project report, read apart, gives the construction
 * activities, the supplies and the planned operation date. Every milestone there is goes in the list. Either part may
 * be missing, and the date is the older of the two.
 */
export function scheduleOf(
  projectId: string,
  snapshot: SolarversoProject | null,
  syncedAt: string | null,
  read: ReadReport | null,
): ProjectSchedule {
  const milestones = snapshot?.nextMilestone ? [toMilestone(snapshot.nextMilestone)] : []
  const dated = snapshot === null ? null : syncedAt
  return {
    projectId,
    progress: snapshot?.progress ?? read?.report.progress ?? null,
    milestones: mostBehindFirst(milestones),
    activities: read?.report.activities ?? [],
    plannedOperationDate: read?.report.plannedOperationDate ?? null,
    supplies: read?.report.supplies ?? [],
    syncedAt: dated !== null && read !== null ? older(dated, read.readAt) : (dated ?? read?.readAt ?? null),
  }
}
