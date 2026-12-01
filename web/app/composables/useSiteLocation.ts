/**
 * Where the resident is, read from the phone while the app is open.
 *
 * The app asks nothing of its own: the phone shows its permission prompt the
 * first time a reading is asked for, and without permission there is simply
 * no reading. Everything here is shared by the whole app through `useState`.
 * The one `watchPosition` lives in `plugins/location.client.ts`; screens add a
 * fresh reading of their own with `requestFix` when a capture starts.
 */
import type { GeoPoint } from '~/features/reports/schemas'
import type { PositionReading, TimedFix } from '~/features/reports/location'
import { useNow } from '@vueuse/core'
import {
  bestFix,
  currentFix,
  FRESH_FIX_MAX_AGE_MS,
  freshFix,
  sampleOf,
  withSample,
} from '~/features/reports/location'
import { MAX_LOCATION_WAIT_MS } from '~/features/reports/pings'

/** The browser's position, flattened. */
export function readingOf(position: GeolocationPosition): PositionReading {
  const { latitude, longitude, accuracy } = position.coords
  return { latitude, longitude, accuracy, timestamp: position.timestamp }
}

export function useSiteLocation() {
  const samples = useState<TimedFix[]>('location:samples', () => [])

  /** Keeps a reading the phone handed over. */
  function record(position: GeolocationPosition) {
    const sample = sampleOf(readingOf(position), Date.now())
    if (sample) samples.value = withSample(samples.value, sample)
  }

  /**
   * Asks the phone for a reading now — at most `FRESH_FIX_MAX_AGE_MS` old — and
   * keeps it. Resolves to it, or to null when there is no permission or no
   * reading in `MAX_LOCATION_WAIT_MS`.
   */
  function requestFix(): Promise<GeoPoint | null> {
    if (!import.meta.client || !('geolocation' in navigator)) return Promise.resolve(null)
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          record(position)
          resolve(sampleOf(readingOf(position), Date.now()))
        },
        () => resolve(null),
        {
          enableHighAccuracy: true,
          maximumAge: FRESH_FIX_MAX_AGE_MS,
          timeout: MAX_LOCATION_WAIT_MS,
        },
      )
    })
  }

  // Ticks so a reading that stops arriving (the phone suspends the watch in the
  // background) is dropped when it gets old, not kept as "current" for hours.
  const now = useNow({ interval: 15_000 })
  /** The latest reading, or null when there is none recent enough. */
  const current = computed<GeoPoint | null>(() => currentFix(samples.value, now.value.getTime()))

  return {
    current,
    samples: readonly(samples),
    record,
    requestFix,
    /** Forgets every reading: someone else signed in. */
    forget: () => (samples.value = []),
    /** Only readings taken since `sinceMs`; null when none, never an older one. */
    freshSince: (sinceMs: number): GeoPoint | null => freshFix(samples.value, sinceMs),
    bestSince: (sinceMs: number): GeoPoint | null => bestFix(samples.value, sinceMs),
  }
}
