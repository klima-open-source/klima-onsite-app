import type { ClaimLimits } from '~/features/people/types'

/**
 * The range the database accepts for each limit (`set_claim_limits`): the form tells them so nobody learns them
 * from a refusal. The database checks them again and is the one that decides; if they change there, change them here.
 */
export const CLAIM_LIMIT_RANGES = {
  approverWindow: { min: 5, max: 100 },
  maxPendingPerProject: { min: 10, max: 1000 },
  maxClaimsPerProjectDay: { min: 10, max: 500 },
  maxClaimsPerAccountDay: { min: 1, max: 10 },
  maxClaimsPerDigestAccountDay: { min: 1, max: 10 },
  pendingDays: { min: 3, max: 60 },
  retentionDays: { min: 7, max: 365 },
} as const satisfies Record<keyof ClaimLimits, { min: number; max: number }>

/** The limits whose value is not a whole number inside its range, by name. Empty when the form may be saved. */
export function limitsOutOfRange(limits: Record<keyof ClaimLimits, number | null>): (keyof ClaimLimits)[] {
  return (Object.keys(CLAIM_LIMIT_RANGES) as (keyof ClaimLimits)[]).filter((name) => {
    const value = limits[name]
    const { min, max } = CLAIM_LIMIT_RANGES[name]
    return value === null || !Number.isInteger(value) || value < min || value > max
  })
}

/** The form as limits to send, or null while one is empty or out of its range. */
export function validLimits(draft: Record<keyof ClaimLimits, number | null>): ClaimLimits | null {
  if (limitsOutOfRange(draft).length > 0) return null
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
