/**
 * How the app is used, recorded on the phone and sent in batches, to improve
 * it. What an event may carry is decided in `~/features/usage/events`: never
 * what the person said or typed, nor where they were.
 *
 * Recording never gets in the way: `track` is synchronous and cheap, and when
 * the phone's storage is full or blocked the event is simply lost, in silence.
 *
 * Kept per person, so a shared phone never sends one person's events with
 * another's session: each batch goes out only while its owner is signed in.
 *
 * Client-only in effect: on the server `track` does nothing and nothing is sent.
 */
import type { UsageProps, UsageRecord } from '~/features/usage/events'
import { logger } from '~/core/logger'
import {
  enqueueUsage,
  platformOf,
  sendQueuedUsage,
  USAGE_BATCH,
  USAGE_STORAGE_PREFIX,
  UsageEvent,
  validUsage,
} from '~/features/usage/events'
import { UsageService } from '~/features/usage/services/usage'

/** What is stored for this key, as stored: an unreadable queue reads as empty and is replaced. */
function readQueue(key: string): unknown[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

export function useUsage() {
  const { user } = useAuth()
  const { appVersion } = useRuntimeConfig().public
  /** Starts with each opening of the app, so its events can be read together. */
  const session = useState<string | null>('usage:session', () => null)
  const service = new UsageService()

  const storageKey = (userId: string) => `${USAGE_STORAGE_PREFIX}${userId}`

  /** Records that something happened. Never throws and never waits. */
  function track<E extends UsageEvent>(name: E, props: UsageProps[E]): void {
    if (!import.meta.client) return
    try {
      const ownerId = user.value?.id
      if (!ownerId) return
      if (name === UsageEvent.APP_OPEN || !session.value) session.value = crypto.randomUUID()

      const record: UsageRecord = {
        id: crypto.randomUUID(),
        sessionId: session.value,
        name,
        props,
        occurredAt: new Date().toISOString(),
        platform: platformOf(navigator.userAgent, navigator.maxTouchPoints),
        standalone: isStandalone(),
        appVersion,
      }
      const key = storageKey(ownerId)
      localStorage.setItem(key, JSON.stringify(enqueueUsage(readQueue(key), record)))
    } catch {
      // Storage full or blocked: this one is lost, and the app carries on.
    }
  }

  /**
   * The page is going away: hands the oldest batch to the browser to deliver
   * afterwards. It stays queued — the browser never says whether it arrived —
   * and the next send repeats it; the database keeps each event once.
   */
  function sendOnLeave(): void {
    try {
      const ownerId = user.value?.id
      if (!ownerId || !navigator.onLine) return
      const batch = validUsage(readQueue(storageKey(ownerId))).slice(0, USAGE_BATCH)
      if (batch.length > 0) service.sendOnLeave(batch)
    } catch {
      // The next opening sends them.
    }
  }

  /** Sends this person's queue, while they are the one signed in. */
  async function send(): Promise<void> {
    const ownerId = user.value?.id
    if (!ownerId) return
    const key = storageKey(ownerId)
    try {
      await sendQueuedUsage({
        read: () => readQueue(key),
        write: (queue) => localStorage.setItem(key, JSON.stringify(queue)),
        send: (batch) => service.send(batch),
        stillOwner: () => navigator.onLine && user.value?.id === ownerId,
      })
    } catch (err) {
      // Stays queued for the next time.
      logger.error('usage', err)
    }
  }

  let sending: Promise<void> | null = null

  /**
   * Sends what is queued. With `leaving`, the page is being hidden and may not
   * come back: the browser is asked to deliver one batch on its own.
   */
  function flush(options: { leaving?: boolean } = {}): Promise<void> {
    if (!import.meta.client) return Promise.resolve()
    if (options.leaving) {
      sendOnLeave()
      return Promise.resolve()
    }
    // Several triggers fire together on opening; one run covers them all.
    sending ??= send().finally(() => (sending = null))
    return sending
  }

  return { track, flush }
}
