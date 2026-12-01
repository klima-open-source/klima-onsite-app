/**
 * Positions recorded each time the app opens, queued on the phone per person
 * and sent whenever there is signal. A day without coverage loses nothing:
 * the queue holds up to `MAX_QUEUED_PINGS` and sends them oldest first.
 */
import type { GeoPoint } from '~/features/reports/schemas'
import { useLocalStorage } from '@vueuse/core'
import { logger } from '~/core/logger'
import {
  enqueuePing,
  LAST_PING_STORAGE_PREFIX,
  PINGS_PER_REQUEST,
  PINGS_STORAGE_PREFIX,
} from '~/features/reports/pings'
import { LocationPingSchema } from '~/features/reports/schemas'
import { LocationService } from '~/features/reports/services/location'

export function useLocationPings() {
  const { user } = useAuth()
  const key = (prefix: string) => `${prefix}${user.value?.id ?? ''}`

  const queue = useLocalStorage<unknown[]>(() => key(PINGS_STORAGE_PREFIX), [])
  const lastAt = useLocalStorage<string | null>(() => key(LAST_PING_STORAGE_PREFIX), null)
  const service = new LocationService()

  /** The last time a ping was recorded, for `shouldPing`. */
  const lastPingAt = computed(() => lastAt.value)

  /** Queues a position. A malformed one is dropped: the server refuses a whole batch for one bad item. */
  function record(point: GeoPoint): void {
    if (!user.value) return
    const parsed = LocationPingSchema.safeParse({
      ...point,
      id: crypto.randomUUID(),
      capturedAt: new Date().toISOString(),
    })
    if (!parsed.success) return
    queue.value = enqueuePing(validPings(queue.value), parsed.data)
    lastAt.value = parsed.data.capturedAt
  }

  function validPings(items: readonly unknown[]) {
    return items.flatMap((item) => {
      const parsed = LocationPingSchema.safeParse(item)
      return parsed.success ? [parsed.data] : []
    })
  }

  let sending: Promise<void> | null = null

  /** Sends the queue in batches, removing only what the server took. */
  function flush(): Promise<void> {
    // Opening the app fires several triggers at once; one run covers them all.
    sending ??= send().finally(() => (sending = null))
    return sending
  }

  async function send(): Promise<void> {
    if (!user.value || !navigator.onLine) return
    try {
      let pending = validPings(queue.value)
      if (pending.length !== queue.value.length) queue.value = pending
      while (pending.length > 0) {
        const batch = pending.slice(0, PINGS_PER_REQUEST)
        await service.sendPings(batch)
        const sent = new Set(batch.map(({ id }) => id))
        // Pings recorded during the request are in the queue, not in `pending`.
        queue.value = validPings(queue.value).filter(({ id }) => !sent.has(id))
        pending = pending.slice(batch.length)
      }
    } catch (err) {
      // Stays queued for the next time the app opens or the signal returns.
      logger.error('location', err)
    }
  }

  return { lastPingAt, record, flush }
}
