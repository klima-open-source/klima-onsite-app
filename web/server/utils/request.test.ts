import { describe, expect, it } from 'vitest'
import { CalendarDateSchema } from '~~/server/utils/request'

describe('CalendarDateSchema', () => {
  it('accepts a day that exists', () => {
    expect(CalendarDateSchema.safeParse('2026-11-29').success).toBe(true)
    expect(CalendarDateSchema.safeParse('2028-02-29').success).toBe(true)
  })

  it.each(['2026-13-45', '2026-02-30', '2027-02-29', '2026-1-5', 'hoy', ''])(
    'refuses %s',
    (value) => {
      expect(CalendarDateSchema.safeParse(value).success).toBe(false)
    },
  )
})
