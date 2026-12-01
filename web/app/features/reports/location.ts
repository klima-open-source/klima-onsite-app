/**
 * Where the phone is: the readings it takes while the app is open, and where a
 * project's site is. Pure. Whether a report was written on the site is the
 * database's call (`site_status_of`); this never decides which project a report
 * goes to either: that is the person's one assigned project.
 */
import type { GeoPoint } from '~/features/reports/schemas'
import type { LatLng } from '~/features/reports/types'

export type TimedFix = GeoPoint & { at: number }

/** A project's coordinates; (0, 0) is how an unfilled row looks, not a place. */
export function siteOf(lat: number | null, lon: number | null): LatLng | null {
  if (lat === null || lon === null) return null
  if (lat === 0 && lon === 0) return null
  return { latitude: lat, longitude: lon }
}

/** The most precise sample since `sinceMs`; failing that, the latest one before it. */
export function bestFix(samples: readonly TimedFix[], sinceMs: number): GeoPoint | null {
  const recent = samples.filter(({ at }) => at >= sinceMs)
  const pool = recent.length > 0 ? recent : samples.slice(-1)
  const best = pool.reduce<TimedFix | null>(
    (winner, sample) => (!winner || sample.accuracyM < winner.accuracyM ? sample : winner),
    null,
  )
  if (!best) return null
  return { latitude: best.latitude, longitude: best.longitude, accuracyM: best.accuracyM }
}

/** A reading older than this is where the resident was, not where they are. */
export const MAX_FIX_AGE_MS = 2 * 60_000

/** Readings older than this, next to the newest one, are dropped. */
export const SAMPLE_WINDOW_MS = 10 * 60_000

/**
 * How old a reading the phone may hand back when the app asks for a fresh one
 * (`getCurrentPosition`): short, but enough not to wake the GPS twice in a row.
 */
export const FRESH_FIX_MAX_AGE_MS = 30_000

/** What the browser gives for one position, flattened. */
export interface PositionReading {
  latitude: number
  longitude: number
  accuracy: number
  /** When the phone took it (`GeolocationPosition.timestamp`). */
  timestamp: number
}

/**
 * A reading as a sample, dated when the phone took it: a cached position handed
 * over again is as old as it is. Never later than when it arrived, so a phone
 * clock that runs ahead cannot make a reading look newer than it is.
 */
export function sampleOf(reading: PositionReading, receivedAt: number): TimedFix | null {
  const { latitude, longitude, accuracy, timestamp } = reading
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    latitude,
    longitude,
    accuracyM: accuracy,
    at: Number.isFinite(timestamp) ? Math.min(timestamp, receivedAt) : receivedAt,
  }
}

/**
 * Adds a sample, in the order the readings were taken. The same reading handed
 * over twice counts once, and readings `SAMPLE_WINDOW_MS` older than the
 * newest are dropped.
 */
export function withSample(samples: readonly TimedFix[], sample: TimedFix): TimedFix[] {
  const repeated = samples.some(
    (known) =>
      known.at === sample.at &&
      known.latitude === sample.latitude &&
      known.longitude === sample.longitude,
  )
  const all = repeated ? [...samples] : [...samples, sample]
  all.sort((a, b) => a.at - b.at)
  const newest = all.at(-1)?.at ?? sample.at
  return all.filter(({ at }) => at >= newest - SAMPLE_WINDOW_MS)
}

/** The latest reading while it is still where the resident is; null once it is too old. */
export function currentFix(samples: readonly TimedFix[], now: number): GeoPoint | null {
  const latest = samples.at(-1)
  if (!latest || now - latest.at > MAX_FIX_AGE_MS) return null
  return { latitude: latest.latitude, longitude: latest.longitude, accuracyM: latest.accuracyM }
}

/**
 * The position to note for an opening of the app at `openedAt`: the most
 * precise reading taken within `MAX_FIX_AGE_MS` of it — the same rule that
 * makes a reading `current`. Null when there is none: the app asks for one.
 */
export function openingFix(samples: readonly TimedFix[], openedAt: number): GeoPoint | null {
  return freshFix(samples, openedAt - MAX_FIX_AGE_MS)
}

/**
 * The most precise sample taken at or after `sinceMs`, or null. Unlike `bestFix`
 * it never falls back to an older one: a position from before the app was
 * opened must not be stamped as if it were from now.
 */
export function freshFix(samples: readonly TimedFix[], sinceMs: number): GeoPoint | null {
  return bestFix(
    samples.filter(({ at }) => at >= sinceMs),
    sinceMs,
  )
}
