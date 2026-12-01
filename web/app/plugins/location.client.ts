/**
 * Keeps the resident's position current while the app is open, and notes
 * where they are each time the app opens, so the board can tell who reached
 * the site first.
 *
 * Owns the app's one `watchPosition`: it runs while someone who reports is
 * signed in, and nothing a screen does can stop it. The phone asks for
 * permission the first time; the app adds no question of its own. Readings are
 * only forgotten when someone else signs in.
 *
 * An opening is the app mounting, the resident coming back to it, and the
 * signal returning: the first two note a position, and every one of them sends
 * whatever is queued. Only for people who report.
 */
import type { GeoPoint } from '~/features/reports/schemas'
import { openingFix } from '~/features/reports/location'
import { MAX_LOCATION_WAIT_MS, shouldPing } from '~/features/reports/pings'
import { UsageEvent } from '~/features/usage/events'

export default defineNuxtPlugin((nuxtApp) => {
  const { can, user } = useAuth()
  const { samples, record, requestFix, forget } = useSiteLocation()
  const { lastPingAt, record: recordPing, flush } = useLocationPings()
  const { track } = useUsage()

  let watchId: number | null = null
  /** What the phone answered this time the app was opened: told once, so the office knows who blocked it. */
  let permitted: boolean | null = null

  function notePermission(allowed: boolean) {
    if (permitted === allowed) return
    permitted = allowed
    track(UsageEvent.LOCATION_CONSENT, { allowed })
  }

  function startWatching() {
    if (watchId !== null || !('geolocation' in navigator)) return
    watchId = navigator.geolocation.watchPosition(
      (position) => {
        record(position)
        notePermission(true)
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) notePermission(false)
      },
      { enableHighAccuracy: true },
    )
  }

  function stopWatching() {
    if (watchId === null) return
    navigator.geolocation.clearWatch(watchId)
    watchId = null
  }

  const isActive = () => !!user.value && can('reports:create')

  /**
   * A position for an opening at `openedAt`: one taken within the two minutes
   * around it, else the first that arrives — from the fresh reading asked for
   * now or from the watcher — or null after `MAX_LOCATION_WAIT_MS`.
   */
  function positionFor(openedAt: number): Promise<GeoPoint | null> {
    void requestFix()
    const known = openingFix(samples.value, openedAt)
    if (known) return Promise.resolve(known)

    return new Promise((resolve) => {
      const done = (point: GeoPoint | null) => {
        clearTimeout(timer)
        stop()
        resolve(point)
      }
      const stop = watch(
        () => openingFix(samples.value, openedAt),
        (point) => point && done(point),
      )
      const timer = setTimeout(() => done(null), MAX_LOCATION_WAIT_MS)
    })
  }

  let opening: Promise<void> | null = null

  async function noteOpening(): Promise<void> {
    if (!isActive()) return
    const point = await positionFor(Date.now())
    if (point && shouldPing(lastPingAt.value, new Date())) recordPing(point)
    if (navigator.onLine) await flush()
  }

  /** One at a time: the app opening fires mount and visibility together. */
  function run() {
    opening ??= noteOpening().finally(() => (opening = null))
  }

  nuxtApp.hook('app:mounted', () => {
    // Another person on the same phone: their position is not the last one's.
    watch(
      () => user.value?.id,
      (userId, before) => {
        if (before !== undefined && userId !== before) forget()
      },
    )

    watch(
      isActive,
      (active) => {
        if (!active) return stopWatching()
        startWatching()
        run()
      },
      { immediate: true },
    )
    window.addEventListener('online', () => isActive() && void flush())
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') run()
    })
  })
})
