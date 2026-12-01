/**
 * Notes each opening of the app, and sends what the phone recorded of its use.
 *
 * An opening is the app starting, someone signing in, or the person coming
 * back after being away for a while (`isNewOpening`). A quick trip away — the
 * camera for FOTO hides the page on Android — is the same opening, in the same
 * session. What is queued goes out on opening, when the signal returns, every
 * minute while the app is open, and once more as the page is hidden, which may
 * be the last chance before the phone closes it.
 */
import { isNewOpening, UsageEvent } from '~/features/usage/events'

/** How often the queue is sent while the app stays open. */
const FLUSH_INTERVAL_MS = 60_000

export default defineNuxtPlugin((nuxtApp) => {
  const { user } = useAuth()
  const { track, flush } = useUsage()

  /** When the page was last hidden; null while it is on screen. */
  let hiddenAt: number | null = null

  function noteOpening() {
    if (user.value) track(UsageEvent.APP_OPEN, { online: navigator.onLine })
  }

  // Now, before any screen mounts: whatever they record belongs to this opening.
  noteOpening()

  nuxtApp.hook('app:mounted', () => {
    void flush()

    // Someone signed in: an opening of their own.
    watch(
      () => user.value?.id,
      (userId) => {
        if (!userId) return
        noteOpening()
        void flush()
      },
    )
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        void flush({ leaving: true })
        return
      }
      const isReturn = isNewOpening(hiddenAt, Date.now())
      hiddenAt = null
      if (!isReturn) return
      noteOpening()
      void flush()
    })
    window.addEventListener('online', () => void flush())
    setInterval(() => void flush(), FLUSH_INTERVAL_MS)
  })
})
