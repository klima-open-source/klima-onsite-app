import { describe, expect, it } from 'vitest'
import { limitsOutOfRange, validLimits } from '~/features/people/limits'

const GOOD = {
  approverWindow: 25,
  maxPendingPerProject: 100,
  maxClaimsPerProjectDay: 40,
  maxClaimsPerAccountDay: 5,
  maxClaimsPerDigestAccountDay: 3,
  pendingDays: 14,
  retentionDays: 30,
}

// The ranges are whatever the server sends; these are made up on purpose, so nothing here can pass by matching a copy.
const RANGES = {
  approverWindow: { min: 6, max: 60 },
  maxPendingPerProject: { min: 11, max: 900 },
  maxClaimsPerProjectDay: { min: 12, max: 400 },
  maxClaimsPerAccountDay: { min: 2, max: 9 },
  maxClaimsPerDigestAccountDay: { min: 2, max: 8 },
  pendingDays: { min: 4, max: 50 },
  retentionDays: { min: 8, max: 300 },
}

describe('limits', () => {
  it('accepts each edge of the served range and refuses one step beyond', () => {
    for (const [name, { min, max }] of Object.entries(RANGES)) {
      expect(limitsOutOfRange({ ...GOOD, [name]: min }, RANGES)).toEqual([])
      expect(limitsOutOfRange({ ...GOOD, [name]: max }, RANGES)).toEqual([])
      expect(limitsOutOfRange({ ...GOOD, [name]: min - 1 }, RANGES)).toEqual([name])
      expect(limitsOutOfRange({ ...GOOD, [name]: max + 1 }, RANGES)).toEqual([name])
    }
  })

  it('refuses an empty or fractional value', () => {
    expect(limitsOutOfRange({ ...GOOD, pendingDays: null }, RANGES)).toEqual(['pendingDays'])
    expect(limitsOutOfRange({ ...GOOD, pendingDays: 3.5 }, RANGES)).toEqual(['pendingDays'])
  })

  it('gives limits to send only when the whole form is valid', () => {
    expect(validLimits(GOOD, RANGES)).toEqual(GOOD)
    expect(validLimits({ ...GOOD, retentionDays: 6 }, RANGES)).toBeNull()
  })
})
