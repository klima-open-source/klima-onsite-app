/**
 * The notices sent to the signed-in resident, kept on the phone so they show
 * with no signal, and their «Entendido».
 *
 * An «Entendido» is hidden at once and waits on the phone, per person, until
 * it reaches the server: on the next refresh, or when the signal returns. It
 * only ever goes out while the person who gave it is the one signed in — the
 * server credits it to the session that sends it.
 */
import type { StoredNotices } from '~/features/notices/types'
import { StorageSerializers, useEventListener, useLocalStorage, useNow } from '@vueuse/core'
import { logger } from '~/core/logger'
import { NOTICE_ACKS_STORAGE_PREFIX, sendAcks, visibleNotices } from '~/features/notices/notices'
import { NoticesService } from '~/features/notices/services/notices'
import { NOTIFICATION_OPENED_MESSAGE } from '~/features/reports/reminders'

/** Often enough for a notice to drop off the screen on the day it turns a week old. */
const CLOCK_TICK_MS = 60_000

export function useNotices() {
  const { user } = useAuth()

  // `initOnMounted`: the server has no local storage, so the first render is
  // empty on both sides and the stored copy arrives after hydration.
  const stored = useLocalStorage<StoredNotices | null>(NOTICES_STORAGE_KEY, null, {
    initOnMounted: true,
    serializer: StorageSerializers.object,
  })
  const pendingAcks = useLocalStorage<string[]>(
    () => `${NOTICE_ACKS_STORAGE_PREFIX}${user.value?.id ?? ''}`,
    [],
    { initOnMounted: true },
  )
  const now = useNow({ interval: CLOCK_TICK_MS })
  const service = new NoticesService()

  /** Only the signed-in person's: a copy someone else left on the phone shows nothing. */
  const notices = computed(() => {
    const copy = stored.value
    const own = copy && copy.userId === user.value?.id ? copy.notices : []
    return visibleNotices(own, pendingAcks.value, now.value)
  })

  /** Sends the «Entendido» waiting, then fetches the list again. */
  async function sync(ownerId: string): Promise<void> {
    const isOwner = () => user.value?.id === ownerId

    const done = await sendAcks(
      pendingAcks.value,
      async (noticeId) => {
        await service.acknowledge(noticeId)
      },
      isOwner,
    )
    if (!isOwner()) return
    if (done.length > 0) {
      // Marked read before leaving the queue, so they stay hidden even if the
      // list below cannot be fetched.
      const readAt = new Date().toISOString()
      if (stored.value?.userId === ownerId) {
        stored.value = {
          userId: ownerId,
          notices: stored.value.notices.map((notice) =>
            done.includes(notice.id) ? { ...notice, readAt } : notice,
          ),
        }
      }
      pendingAcks.value = pendingAcks.value.filter((noticeId) => !done.includes(noticeId))
    }

    try {
      const fresh = await service.listMine()
      if (isOwner()) stored.value = { userId: ownerId, notices: fresh }
    } catch (err) {
      // The copy on the phone stays on screen.
      logger.error('notices', err)
    }
  }

  let running: Promise<void> | null = null
  let again = false

  /**
   * One run at a time. A call during a run asks for one more after it, so an
   * «Entendido» given meanwhile is sent then — and a list fetched before it
   * reached the server never brings its notice back.
   */
  function refresh(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        const ownerId = user.value?.id
        // Without signal this does nothing, and the stored copy stays on screen.
        if (!ownerId || !navigator.onLine) return
        await sync(ownerId)
      } while (again)
    })().finally(() => (running = null))
    return running
  }

  /** «Entendido»: hidden now, sent now or as soon as there is signal. */
  function acknowledge(noticeId: string): void {
    if (!user.value || pendingAcks.value.includes(noticeId)) return
    pendingAcks.value = [...pendingAcks.value, noticeId]
    void refresh()
  }

  if (import.meta.client) {
    useEventListener(window, 'online', () => void refresh())
    // Back from the background, or from tapping a notice's notification.
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') void refresh()
    })
    // A notification tapped while the app is already open: the service worker
    // focuses it without reloading and posts this. The page may never have
    // been hidden, so this is the only cue that a new notice is waiting.
    useEventListener(navigator.serviceWorker, 'message', ({ data }: MessageEvent<unknown>) => {
      if ((data as { type?: unknown } | null)?.type === NOTIFICATION_OPENED_MESSAGE) void refresh()
    })
  }

  return { notices, refresh, acknowledge }
}
