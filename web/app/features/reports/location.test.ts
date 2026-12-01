import { describe, expect, it } from 'vitest'
import {
  bestFix,
  currentFix,
  freshFix,
  MAX_FIX_AGE_MS,
  openingFix,
  SAMPLE_WINDOW_MS,
  sampleOf,
  siteOf,
  withSample,
} from './location'

// ~111.2 m per 0.001 degree of latitude.
const at = (meters: number) => ({ latitude: 9 + meters / 111_195, longitude: -74 })
const fix = (meters: number, accuracyM: number) => ({ ...at(meters), accuracyM })

describe('siteOf', () => {
  it('treats missing or zero coordinates as no site', () => {
    expect(siteOf(0, 0)).toBeNull()
    expect(siteOf(9.2, null)).toBeNull()
    expect(siteOf(null, -74)).toBeNull()
    expect(siteOf(9.2, -74.1)).toEqual({ latitude: 9.2, longitude: -74.1 })
  })
})

describe('bestFix', () => {
  const sample = (meters: number, accuracyM: number, atMs: number) => ({
    ...fix(meters, accuracyM),
    at: atMs,
  })

  it('takes the most precise sample since the cutoff', () => {
    const samples = [sample(0, 5, 100), sample(0, 40, 1000), sample(0, 20, 2000)]
    expect(bestFix(samples, 500)?.accuracyM).toBe(20)
  })

  it('settles for the latest older sample when nothing is recent', () => {
    const samples = [sample(0, 5, 100), sample(0, 40, 200)]
    expect(bestFix(samples, 500)?.accuracyM).toBe(40)
  })

  it('has nothing without samples', () => {
    expect(bestFix([], 0)).toBeNull()
  })
})

describe('sampleOf', () => {
  const reading = (timestamp: number) => ({ ...at(0), accuracy: 12, timestamp })

  it('keeps when the reading was taken, not when it arrived', () => {
    expect(sampleOf(reading(5_000), 9_000)).toEqual({ ...at(0), accuracyM: 12, at: 5_000 })
  })

  it('never dates a reading after it arrived: a phone clock ahead must not make it look newer', () => {
    expect(sampleOf(reading(20_000), 9_000)?.at).toBe(9_000)
    expect(sampleOf(reading(Number.NaN), 9_000)?.at).toBe(9_000)
  })

  it('drops a reading without a place', () => {
    expect(sampleOf({ latitude: Number.NaN, longitude: -74, accuracy: 5, timestamp: 1 }, 2)).toBe(
      null,
    )
  })
})

describe('withSample', () => {
  const sample = (atMs: number, accuracyM = 10, meters = 0) => ({
    ...fix(meters, accuracyM),
    at: atMs,
  })

  it('records every reading the phone hands over, the first one included', () => {
    // Round 1: readings were wiped at start-up and a phone at rest never got one recorded.
    expect(withSample([], sample(1_000))).toEqual([sample(1_000)])
    expect(withSample([sample(1_000)], sample(2_000))).toEqual([sample(1_000), sample(2_000)])
  })

  it('does not count the same reading twice when the phone hands it over again', () => {
    expect(withSample([sample(1_000)], sample(1_000))).toEqual([sample(1_000)])
  })

  it('keeps the readings in the order they were taken: an old one arriving late is not the latest', () => {
    const samples = withSample([sample(5_000, 10, 0)], sample(2_000, 10, 900))
    expect(samples.at(-1)?.at).toBe(5_000)
  })

  it('forgets readings ten minutes older than the newest', () => {
    const old = sample(0)
    const recent = sample(SAMPLE_WINDOW_MS + 1)
    expect(withSample([old], recent)).toEqual([recent])
  })
})

describe('currentFix', () => {
  const sample = (atMs: number) => ({ ...fix(0, 10), at: atMs })

  it('is the latest reading while it is under two minutes old', () => {
    expect(currentFix([sample(0), sample(10_000)], 10_000 + MAX_FIX_AGE_MS)?.accuracyM).toBe(10)
  })

  it('is nothing once the latest reading is older than that', () => {
    expect(currentFix([sample(0)], MAX_FIX_AGE_MS + 1)).toBeNull()
    expect(currentFix([], 0)).toBeNull()
  })
})

describe('openingFix', () => {
  const sample = (atMs: number, accuracyM: number) => ({ ...fix(0, accuracyM), at: atMs })
  const OPENED = 1_000_000

  it('takes a reading from just before the app was opened, within the same two minutes as `current`', () => {
    // Round 1: only readings after the opening counted, and a phone at rest sent none.
    expect(openingFix([sample(OPENED - 30_000, 15)], OPENED)?.accuracyM).toBe(15)
    expect(openingFix([sample(OPENED - MAX_FIX_AGE_MS, 15)], OPENED)?.accuracyM).toBe(15)
  })

  it('prefers the most precise of those readings', () => {
    const samples = [sample(OPENED - 60_000, 40), sample(OPENED - 10_000, 8), sample(OPENED, 25)]
    expect(openingFix(samples, OPENED)?.accuracyM).toBe(8)
  })

  it('has none when every reading is older: the app then asks for a new one', () => {
    expect(openingFix([sample(OPENED - MAX_FIX_AGE_MS - 1, 5)], OPENED)).toBeNull()
    expect(openingFix([], OPENED)).toBeNull()
  })
})

describe('freshFix', () => {
  const sample = (at: number, accuracyM: number) => ({ ...fix(0, accuracyM), at })

  it('ignores samples from before the cutoff, even when they are all there is', () => {
    expect(freshFix([sample(1000, 5)], 2000)).toBeNull()
  })

  it('picks the most precise sample since the cutoff', () => {
    const picked = freshFix([sample(1000, 3), sample(2500, 40), sample(3000, 8)], 2000)
    expect(picked?.accuracyM).toBe(8)
  })

  it('has nothing without samples', () => {
    expect(freshFix([], 0)).toBeNull()
  })
})
