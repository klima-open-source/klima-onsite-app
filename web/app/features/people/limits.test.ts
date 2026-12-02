import { describe, expect, it } from 'vitest'
import { CLAIM_LIMIT_RANGES, limitsOutOfRange, validLimits } from '~/features/people/limits'

const GOOD = {
  approverWindow: 25,
  maxPendingPerProject: 100,
  maxClaimsPerProjectDay: 40,
  maxClaimsPerAccountDay: 5,
  maxClaimsPerDigestAccountDay: 3,
  pendingDays: 14,
  retentionDays: 30,
}

describe('limits', () => {
  it('accepts each edge of its range and refuses one step beyond', () => {
    for (const [name, { min, max }] of Object.entries(CLAIM_LIMIT_RANGES)) {
      expect(limitsOutOfRange({ ...GOOD, [name]: min })).toEqual([])
      expect(limitsOutOfRange({ ...GOOD, [name]: max })).toEqual([])
      expect(limitsOutOfRange({ ...GOOD, [name]: min - 1 })).toEqual([name])
      expect(limitsOutOfRange({ ...GOOD, [name]: max + 1 })).toEqual([name])
    }
  })

  it('refuses an empty or fractional value', () => {
    expect(limitsOutOfRange({ ...GOOD, pendingDays: null })).toEqual(['pendingDays'])
    expect(limitsOutOfRange({ ...GOOD, pendingDays: 3.5 })).toEqual(['pendingDays'])
  })

  it('gives limits to send only when the whole form is valid', () => {
    expect(validLimits(GOOD)).toEqual(GOOD)
    expect(validLimits({ ...GOOD, retentionDays: 6 })).toBeNull()
  })
})
