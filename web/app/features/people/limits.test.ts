import { readFileSync } from 'node:fs'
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

describe('the ranges against the migration', () => {
  it('are the ones set_claim_limits enforces, so they cannot drift', () => {
    const sql = readFileSync(
      new URL('../../../supabase/migrations/20261203000000_cedula_accounts.sql', import.meta.url),
      'utf8',
    )
    const body = sql.slice(sql.indexOf('create function public.set_claim_limits'))
    const found = [...body.matchAll(/p_(\w+) not between (\d+) and (\d+)/g)].map(([, name, min, max]) => [
      (name ?? '').replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase()),
      { min: Number(min), max: Number(max) },
    ])

    expect(Object.fromEntries(found)).toEqual(CLAIM_LIMIT_RANGES)
  })
})
