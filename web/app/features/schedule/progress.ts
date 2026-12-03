import type { MilestoneProgress, ProjectSchedule, SolarversoProject } from '~/features/schedule/types'
import { MilestoneStatus } from '~/features/schedule/types'

/** Within this many points of the plan, either way, a milestone is on track. */
export const ON_TRACK_TOLERANCE_POINTS = 3

/** A copy of Solarverso older than this many days is said with its date, not as «the data». */
export const SCHEDULE_STALE_AFTER_DAYS = 3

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

function toMilestone(
  name: string,
  progress: number | null,
  expected: number | null,
): MilestoneProgress {
  return {
    name,
    progress,
    expected,
    delta: progress !== null && expected !== null ? progress - expected : null,
    status: milestoneStatus(progress, expected),
  }
}

/**
 * What the app keeps of Solarverso for an obra, as its schedule. Solarverso's read gives the obra's overall progress
 * and the milestone it is working on (`nextMilestone`); every milestone there is goes in the list, so the day the read
 * brings more of them nothing here changes.
 */
export function scheduleOf(
  projectId: string,
  snapshot: SolarversoProject | null,
  syncedAt: string | null,
): ProjectSchedule {
  if (snapshot === null) return { projectId, progress: null, milestones: [], syncedAt: null }
  const milestones = snapshot.nextMilestone
    ? [toMilestone(snapshot.nextMilestone.name, snapshot.nextMilestone.progress, snapshot.nextMilestone.expectedProgress)]
    : []
  return {
    projectId,
    progress: snapshot.progress,
    milestones: mostBehindFirst(milestones),
    syncedAt,
  }
}
