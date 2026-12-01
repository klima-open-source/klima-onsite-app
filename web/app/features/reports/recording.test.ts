import { describe, expect, it } from 'vitest'
import {
  acceptsStartTap,
  acceptsStopTap,
  keepsAudio,
  MIN_AUDIO_MS,
  START_GUARD_MS,
  STOP_GUARD_MS,
} from '~/features/reports/recording'

const STARTED = 1_000_000

describe('acceptsStopTap', () => {
  it.each([60, 150, 300, 600, 1499])(
    'ignores the second tap of a gloved double tap, %i ms after recording started',
    (gapMs) => {
      expect(acceptsStopTap(STARTED, STARTED + gapMs)).toBe(false)
    },
  )

  it('stops on a tap once the guard has passed', () => {
    expect(acceptsStopTap(STARTED, STARTED + STOP_GUARD_MS)).toBe(true)
    expect(acceptsStopTap(STARTED, STARTED + 42_000)).toBe(true)
  })

  it('guards one and a half seconds', () => {
    expect(STOP_GUARD_MS).toBe(1500)
  })
})

describe('acceptsStartTap', () => {
  it('starts on the first tap ever', () => {
    expect(acceptsStartTap(null, STARTED)).toBe(true)
  })

  it('ignores the second tap of a double tap on "stop": it must not start another recording', () => {
    expect(acceptsStartTap(STARTED, STARTED + 150)).toBe(false)
    expect(acceptsStartTap(STARTED, STARTED + START_GUARD_MS - 1)).toBe(false)
  })

  it('starts again once the guard has passed', () => {
    expect(acceptsStartTap(STARTED, STARTED + START_GUARD_MS)).toBe(true)
  })
})

describe('keepsAudio', () => {
  it('drops a recording shorter than a second: nobody said anything in it', () => {
    expect(keepsAudio(0)).toBe(false)
    expect(keepsAudio(400)).toBe(false)
    expect(keepsAudio(MIN_AUDIO_MS - 1)).toBe(false)
  })

  it('keeps one of a second or more', () => {
    expect(keepsAudio(MIN_AUDIO_MS)).toBe(true)
    expect(keepsAudio(95_000)).toBe(true)
  })

  it('takes a second as the minimum', () => {
    expect(MIN_AUDIO_MS).toBe(1000)
  })
})
