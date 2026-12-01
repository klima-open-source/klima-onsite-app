import { describe, expect, it } from 'vitest'
import { todayIn } from './date'

describe('todayIn', () => {
  const BOGOTA = 'America/Bogota'

  it('turns the day at midnight on site, not at midnight UTC', () => {
    // 23:59 in Bogotá is already 04:59 of the next day in UTC.
    expect(todayIn(BOGOTA, new Date('2026-11-30T04:59:00Z'))).toBe('2026-11-29')
    expect(todayIn(BOGOTA, new Date('2026-11-30T05:00:00Z'))).toBe('2026-11-30')
  })

  it('gives the next day to a screen left open overnight', () => {
    const evening = todayIn(BOGOTA, new Date('2026-11-29T23:30:00Z'))
    const morning = todayIn(BOGOTA, new Date('2026-11-30T11:30:00Z'))
    expect([evening, morning]).toEqual(['2026-11-29', '2026-11-30'])
  })
})
