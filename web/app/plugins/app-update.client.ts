/**
 * Brings each new version of the app to the phone without ever cutting what
 * the resident is doing; `features/app-update/update.ts` decides when.
 *
 * - Registers the service worker here, not with @vite-pwa/nuxt's plugin: that
 *   one reloads the page the moment a new version takes over, recording or not.
 * - Asks for a new version when the app comes back to the front and every hour
 *   while it is open: a conditional request, a few hundred bytes when nothing
 *   changed.
 * - Once one is installed and waiting, looks every few seconds — and as soon as
 *   it arrives or the app comes back — for a moment where reloading loses
 *   nothing and lands on a page that opens; then tells it to take over, and
 *   reloads into it.
 */
import { useEventListener, useIntervalFn } from '@vueuse/core'
import { logger } from '~/core/logger'
import {
  APPLY_UPDATE_MESSAGE,
  mayApplyUpdate,
  NewVersion,
  RETURN_SETTLE_MS,
  TAKE_OVER_ASKS,
  UPDATE_CHECK_EVERY_MS,
  UPDATE_RECHECK_AFTER_MS,
} from '~/features/app-update/update'

/** Where @vite-pwa builds `service-worker/sw.ts`, and the scope it has always been registered with. */
const SERVICE_WORKER_URL = '/sw.js'
const SERVICE_WORKER_SCOPE = '/'

/** How often a waiting version looks for its moment. */
const LOOK_EVERY_MS = 5_000

/**
 * Whether the copy this page would reload into can start without signal: the
 * one the waiting version staged, else the one in use — and every build file
 * it needs to start is stored on the phone.
 */
async function storedPageStarts(path: string): Promise<boolean> {
  if (!FIELD_PAGES.some((page) => page === path) || !('caches' in window)) return false
  // The page itself, exactly: the copy the worker serves (`service-worker/sw.ts`).
  const copy =
    (await caches.match(path, { cacheName: FIELD_PAGES_NEXT_CACHE })) ??
    (await caches.match(path, { cacheName: FIELD_PAGES_CACHE }))
  if (!copy) return false
  const files = shellAssets(await copy.text())
  const stored = await Promise.all(files.map((file) => caches.match(file, { ignoreSearch: true })))
  return stored.every(Boolean)
}

export default defineNuxtPlugin(() => {
  if (!('serviceWorker' in navigator)) return
  let workers: ServiceWorkerContainer
  try {
    workers = navigator.serviceWorker
  } catch {
    // Some browsers throw here with storage turned off: the app runs, without updates in place.
    return
  }

  const guard = useReportGuard()
  const { isSyncing } = useOutbox()
  const router = useRouter()

  let registration: ServiceWorkerRegistration | null = null
  let version = NewVersion.NONE
  /** A version was in charge when the page opened: a later change of hands is a new one taking over. */
  let controlled = workers.controller !== null
  let visibleSince = Date.now()
  let lastTouchAt: number | null = null
  let lastCheckAt = Date.now()
  /** Times the waiting version was told to take over since the app last came to the front. */
  let asks = 0

  async function applyIfSafe(): Promise<void> {
    if (version === NewVersion.NONE) return
    const path = router.currentRoute.value.path
    const landsSafely = navigator.onLine || (await storedPageStarts(path))
    const apply = mayApplyUpdate({
      version,
      visible: document.visibilityState === 'visible',
      underWay: guard.reason.value !== null || guard.unsaved.value || isSyncing.value,
      onReportScreen: FIELD_PAGES.some((page) => page === path),
      now: Date.now(),
      visibleSince,
      lastTouchAt,
      landsSafely,
    })
    if (!apply) return
    if (version === NewVersion.IN_CHARGE) {
      window.location.reload()
      return
    }
    // It takes over only if this is the one window open (`service-worker/sw.ts`).
    if (asks >= TAKE_OVER_ASKS || !registration?.waiting) return
    asks += 1
    registration.waiting.postMessage({ type: APPLY_UPDATE_MESSAGE })
  }

  function followInstall(worker: ServiceWorker | null): void {
    worker?.addEventListener('statechange', () => {
      // Installed while another version is in charge: an update, waiting for its moment.
      if (worker.state === 'installed' && workers.controller) {
        version = NewVersion.WAITING
        void applyIfSafe()
      }
    })
  }

  async function check(): Promise<void> {
    if (!registration || !navigator.onLine) return
    lastCheckAt = Date.now()
    try {
      await registration.update()
    } catch {
      // No signal after all, or the server did not answer: the next check asks again.
    }
  }

  async function register(): Promise<void> {
    try {
      registration = await workers.register(SERVICE_WORKER_URL, { scope: SERVICE_WORKER_SCOPE })
    } catch (err) {
      logger.error('service-worker', err)
      return
    }
    if (registration.waiting && workers.controller) version = NewVersion.WAITING
    followInstall(registration.installing)
    registration.addEventListener('updatefound', () =>
      followInstall(registration?.installing ?? null),
    )
    void applyIfSafe()
    // Opening the app asks too, whatever the browser's own schedule.
    void check()
  }

  workers.addEventListener('controllerchange', () => {
    // The first version on the phone took over the page that installed it: nothing to reload.
    if (!controlled) {
      controlled = true
      return
    }
    version = NewVersion.IN_CHARGE
    void applyIfSafe()
  })

  useEventListener(
    window,
    ['pointerdown', 'keydown', 'input'],
    () => {
      lastTouchAt = Date.now()
    },
    { capture: true, passive: true },
  )
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    visibleSince = Date.now()
    asks = 0
    if (visibleSince - lastCheckAt >= UPDATE_RECHECK_AFTER_MS) void check()
    setTimeout(() => void applyIfSafe(), RETURN_SETTLE_MS)
  })
  useIntervalFn(() => {
    if (document.visibilityState === 'visible') void check()
  }, UPDATE_CHECK_EVERY_MS)
  useIntervalFn(() => void applyIfSafe(), LOOK_EVERY_MS)

  // After the page's own files: installing a version downloads the whole build.
  if (document.readyState === 'complete') void register()
  else window.addEventListener('load', () => void register(), { once: true })
})
