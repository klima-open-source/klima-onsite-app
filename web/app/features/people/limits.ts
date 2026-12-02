import type { ClaimLimits, ClaimLimitsDraft, LimitRange } from '~/features/people/types'

/** The ranges the server sent with the settings: the database's own, so the screen keeps no copy of them. */
export type LimitRanges = Record<keyof ClaimLimits, LimitRange>

/** The limits whose value is not a whole number inside its range, by name. Empty when the form may be saved. */
export function limitsOutOfRange(
  limits: ClaimLimitsDraft,
  ranges: LimitRanges,
): (keyof ClaimLimits)[] {
  return (Object.keys(ranges) as (keyof ClaimLimits)[]).filter((name) => {
    const value = limits[name]
    const { min, max } = ranges[name]
    return value === null || !Number.isInteger(value) || value < min || value > max
  })
}

/** The form as limits to send, or null while one is empty or out of its range. */
export function validLimits(draft: ClaimLimitsDraft, ranges: LimitRanges): ClaimLimits | null {
  if (limitsOutOfRange(draft, ranges).length > 0) return null
  const { approverWindow, maxPendingPerProject, maxClaimsPerProjectDay } = draft
  const { maxClaimsPerAccountDay, maxClaimsPerDigestAccountDay, pendingDays, retentionDays } = draft
  if (
    approverWindow === null ||
    maxPendingPerProject === null ||
    maxClaimsPerProjectDay === null ||
    maxClaimsPerAccountDay === null ||
    maxClaimsPerDigestAccountDay === null ||
    pendingDays === null ||
    retentionDays === null
  ) {
    return null
  }
  return {
    approverWindow,
    maxPendingPerProject,
    maxClaimsPerProjectDay,
    maxClaimsPerAccountDay,
    maxClaimsPerDigestAccountDay,
    pendingDays,
    retentionDays,
  }
}
