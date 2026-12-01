/**
 * Keeps the phone ready for a day without coverage, and empties the outbox
 * when coverage returns.
 *
 * Sends queued reports without being asked: when the app opens, when the phone
 * finds signal again, and when the resident comes back to the app. Nobody
 * should have to remember to press "send" after a day without coverage.
 */
import { createOutboxStore } from '~/features/reports/storage/outbox-idb'
import { OUTBOX_SYNCED_MESSAGE } from '~/features/reports/sync-lock'

/**
 * Fetches the field pages once the service worker is in control, so it stores
 * a copy of each. Without this, a resident who signed in and went straight to
 * site would find no copy of the report screen the first time they are offline.
 *
 * Resolves to whether every page was really stored. Before sign-in they answer
 * with a redirect to the login page, which is not a copy worth keeping.
 */
async function keepFieldPages(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !navigator.onLine) return false

  await navigator.serviceWorker.ready
  // "Ready" is not "in control": on a first visit the worker takes over a
  // moment later, and a fetch made before that would bypass it and store nothing.
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
    })
  }

  const responses = await Promise.allSettled(
    FIELD_PAGES.map((page) => fetch(page, { credentials: 'same-origin' })),
  )
  return responses.every(
    (result) => result.status === 'fulfilled' && result.value.ok && !result.value.redirected,
  )
}

export default defineNuxtPlugin((nuxtApp) => {
  const { load, sync, checkFiles } = useOutbox()
  const { can, user } = useAuth()
  const { check } = useOfflineReadiness()
  const { keepPrompt, rememberInstalled } = useInstallApp()

  // Chrome offers to install only once per visit, and early: catch it now so
  // the install card can make the offer later, with its own button.
  window.addEventListener('beforeinstallprompt', keepPrompt)
  // Installed from the card or from the browser's own menu: the card stops offering.
  window.addEventListener('appinstalled', rememberInstalled)

  let fieldPagesKept = false
  async function keepFieldPagesOnce() {
    // Only for people who report: a coordinator would be refused these pages.
    if (fieldPagesKept || !can('reports:create')) return
    fieldPagesKept = await keepFieldPages()
    if (fieldPagesKept) await check()
  }

  // Tried again on each navigation until it works: the app usually starts on
  // the login screen, and the copies can only be made once signed in.
  useRouter().afterEach(() => void keepFieldPagesOnce())

  /**
   * Who is signed in decides whose reports may leave this phone — the service
   * worker reads it from the device store. On sign-out the unsent reports stay:
   * they are their author's, and only that person's session sends them.
   */
  async function followSession(userId: string | null) {
    await createOutboxStore().saveOwner(userId)
    fieldPagesKept = false
    await load()
    if (userId !== null) {
      // Ask the browser not to evict the outbox under storage pressure. Granted
      // silently for installed apps; a refusal changes nothing else. Only for
      // whoever reports: Firefox asks the person, and the office has no outbox.
      if (can('reports:create')) void navigator.storage?.persist?.()
      void sync()
      void keepFieldPagesOnce()
    }
  }

  nuxtApp.hook('app:mounted', async () => {
    void checkFiles()

    watch(
      () => user.value?.id ?? null,
      (userId) => void followSession(userId),
      { immediate: true },
    )

    // A new version of the app took over: its build files replaced the old
    // ones, so the stored copies of the pages must be refreshed to match.
    navigator.serviceWorker?.addEventListener('controllerchange', () => {
      fieldPagesKept = false
      void keepFieldPagesOnce()
    })

    // The service worker sent the queue in the background: show it as sent.
    navigator.serviceWorker?.addEventListener('message', (event: MessageEvent) => {
      if (event.data?.type === OUTBOX_SYNCED_MESSAGE) void load()
    })

    window.addEventListener('online', () => void sync())
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void sync()
    })
  })
})
