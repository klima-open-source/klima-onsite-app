import { describe, expect, it } from 'vitest'
import { UsageRange } from '~/features/usage/types'
import { DayRangeSchema, durationLabel, isIdle, percentLabel, rangeOf } from './summary'

// How the office reads the use of the app: which days a range covers, who to
// call because they stopped opening it, and how the numbers are written.

const NOW = new Date('2026-11-30T15:00:00Z')
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 60 * 60_000).toISOString()

describe('rangeOf', () => {
  it('covers today, the last 7 days or the last 30, today included', () => {
    expect(rangeOf(UsageRange.TODAY, '2026-11-30')).toEqual({
      from: '2026-11-30',
      to: '2026-11-30',
    })
    expect(rangeOf(UsageRange.WEEK, '2026-11-30')).toEqual({ from: '2026-11-24', to: '2026-11-30' })
    expect(rangeOf(UsageRange.MONTH, '2026-11-30')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    })
  })

  it('makes ranges the server takes', () => {
    for (const range of Object.values(UsageRange)) {
      expect(DayRangeSchema.safeParse(rangeOf(range, '2026-11-30')).success).toBe(true)
    }
  })
})

describe('DayRangeSchema', () => {
  it('refuses a range that is not two days in order, nor one longer than 92 days', () => {
    expect(DayRangeSchema.safeParse({ from: '2026-11-30', to: '2026-11-24' }).success).toBe(false)
    expect(DayRangeSchema.safeParse({ from: '2026-01-01', to: '2026-11-30' }).success).toBe(false)
    expect(DayRangeSchema.safeParse({ from: 'ayer', to: '2026-11-30' }).success).toBe(false)
    expect(DayRangeSchema.safeParse({ from: '2026-08-30', to: '2026-11-30' }).success).toBe(true)
  })
})

describe('isIdle', () => {
  it('flags whoever has not opened the app in two days or more, or never', () => {
    expect(isIdle(hoursAgo(47), NOW)).toBe(false)
    expect(isIdle(hoursAgo(48), NOW)).toBe(true)
    expect(isIdle(null, NOW)).toBe(true)
  })
})

describe('durationLabel', () => {
  it('writes a time to send the way one would say it', () => {
    expect(durationLabel(45)).toBe('45 s')
    expect(durationLabel(60)).toBe('1 min')
    expect(durationLabel(200)).toBe('3 min 20 s')
    expect(durationLabel(3_900)).toBe('1 h 5 min')
    expect(durationLabel(null)).toBe('—')
  })
})

describe('percentLabel', () => {
  it('writes a share, or a dash when there was nothing to count', () => {
    expect(percentLabel(25)).toBe('25 %')
    expect(percentLabel(null)).toBe('—')
  })
})
