import { describe, expect, it } from 'vitest'
import { correctedCapturedAt, momentOf, startedMoments } from '~/features/reports/moments'
import { ReportMoment } from '~/features/reports/types'

describe('momentOf', () => {
  it('takes the moment from the first capture, not from when it was sent', () => {
    // Bogotá is UTC-5: 10:58, 11:00, 14:59, 15:00 and 2:00 a. m.
    expect(momentOf('2026-11-30T15:58:00Z')).toBe(ReportMoment.MORNING)
    expect(momentOf('2026-11-30T16:00:00Z')).toBe(ReportMoment.MIDDAY)
    expect(momentOf('2026-11-30T19:59:00Z')).toBe(ReportMoment.MIDDAY)
    expect(momentOf('2026-11-30T20:00:00Z')).toBe(ReportMoment.AFTERNOON)
    expect(momentOf('2026-11-30T07:00:00Z')).toBe(ReportMoment.MORNING)
  })

  it('accepts a Date as well', () => {
    expect(momentOf(new Date('2026-11-30T20:00:00Z'))).toBe(ReportMoment.AFTERNOON)
  })
})

describe('correctedCapturedAt', () => {
  const CAPTURED = '2026-11-30T14:05:00.000Z'

  it("shifts the capture by the phone's clock error", () => {
    // The phone is 3 hours behind: it thinks it is 9:10 when it is 12:10.
    expect(
      correctedCapturedAt(
        CAPTURED,
        '2026-11-30T14:10:00.000Z',
        new Date('2026-11-30T17:10:00.000Z'),
      ),
    ).toBe('2026-11-30T17:05:00.000Z')
    // The phone is 2 hours ahead: the capture moves 2 hours back.
    expect(
      correctedCapturedAt(
        CAPTURED,
        '2026-11-30T16:10:00.000Z',
        new Date('2026-11-30T14:10:00.000Z'),
      ),
    ).toBe('2026-11-30T12:05:00.000Z')
  })

  it('leaves the capture alone when the clock is right to within the tolerance', () => {
    expect(
      correctedCapturedAt(
        CAPTURED,
        '2026-11-30T14:10:00.000Z',
        new Date('2026-11-30T14:11:30.000Z'),
      ),
    ).toBe(CAPTURED)
  })

  it('leaves the capture alone when the phone did not say what time it is', () => {
    expect(correctedCapturedAt(CAPTURED, null, new Date('2026-11-30T17:10:00.000Z'))).toBe(CAPTURED)
  })
})

describe('startedMoments', () => {
  const { MORNING, MIDDAY, AFTERNOON } = ReportMoment

  it("lists today's moments up to the current one, by Bogotá's clock", () => {
    // 10:59 and 11:00 a. m., and 3:00 p. m., on Monday the 30th.
    expect(startedMoments('2026-11-30', new Date('2026-11-30T15:59:00Z'))).toEqual([MORNING])
    expect(startedMoments('2026-11-30', new Date('2026-11-30T16:00:00Z'))).toEqual([
      MORNING,
      MIDDAY,
    ])
    expect(startedMoments('2026-11-30', new Date('2026-11-30T20:00:00Z'))).toEqual([
      MORNING,
      MIDDAY,
      AFTERNOON,
    ])
  })

  it('takes every moment of a past day as begun, and none of a day still to come', () => {
    // 8 p. m. on the 30th is already the 1st in UTC: the day is still the 30th.
    expect(startedMoments('2026-11-29', new Date('2026-11-30T12:00:00Z'))).toEqual([
      MORNING,
      MIDDAY,
      AFTERNOON,
    ])
    expect(startedMoments('2026-12-01', new Date('2026-12-01T01:00:00Z'))).toEqual([])
  })
})
