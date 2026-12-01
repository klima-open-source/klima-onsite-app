/// <reference lib="webworker" />
/**
 * The service worker: what makes the app open, and send reports, without
 * signal.
 *
 * - Every build asset is stored on install, so no screen is missing its code.
 * - The field page ("Hoy", the report form) opens at once from its last good
 *   copy and is refreshed behind it: its data comes through `/api` anyway. A
 *   copy is only served if every build file it needs to start is stored here:
 *   one missing and the page would spin forever without signal. Sent to sign
 *   in, the copy stays (recording goes on without signal); sent anywhere
 *   else, it goes.
 * - A new version never takes over an open page on its own: it waits,
 *   installed, until the page says nothing would be lost
 *   (`features/app-update/update.ts`), or until the app is closed. Whoever
 *   had the field page without signal still has it after the change.
 * - Queued reports are sent from here when the browser says signal is back,
 *   with the app open or not (Chrome on Android; elsewhere the page sends them
 *   when it opens). The same outbox, store and gateway as the page are used,
 *   under the same lock, so a report never goes out twice.
 * - Reminders and notices arrive here as pushes and are shown as
 *   notifications; tapping one brings the app forward — never reloading or
 *   moving an app that is already open, which would lose a recording in
 *   progress. A push also asks for the outbox to be emptied: it means signal.
 * - A subscription the browser renews on its own is passed on to the server.
 *
 * `/api` is never cached: reports wait in the outbox, not in a cache.
 */
import type { ErrorCode } from '~/core/errors'
import type { PrecacheEntry } from '@vite-pwa/workbox-swkit/precaching'
import type { PushMessage } from '~/features/reports/schemas'
import type { PluginState } from '@vite-pwa/workbox-swkit/core'
import { cacheNames, clientsClaim } from '@vite-pwa/workbox-swkit/core'
import {
  cleanupOutdatedCaches,
  PrecacheController,
  PrecacheRoute,
} from '@vite-pwa/workbox-swkit/precaching'
import { registerRoute } from '@vite-pwa/workbox-swkit/routing'
import { StaleWhileRevalidate } from '@vite-pwa/workbox-swkit/strategies'
import { APP_BRANDING } from '~/config/app'
import { APPLY_UPDATE_MESSAGE } from '~/features/app-update/update'
import { registerOutboxSync } from '~/features/reports/background-sync'
import { syncOutbox } from '~/features/reports/outbox'
import { NOTIFICATION_OPENED_MESSAGE } from '~/features/reports/reminders'
import { PushMessageSchema } from '~/features/reports/schemas'
import { createOutboxGateway } from '~/features/reports/services/outbox-gateway'
import { renewPushSubscription } from '~/features/reports/services/push-renewal'
import { createOutboxStore } from '~/features/reports/storage/outbox-idb'
import { OUTBOX_SYNC_TAG, OUTBOX_SYNCED_MESSAGE, runExclusive } from '~/features/reports/sync-lock'
import {
  BUILD_ASSETS_PREFIX,
  FIELD_PAGES,
  FIELD_PAGES_CACHE,
  FIELD_PAGES_FILES_CACHE,
  FIELD_PAGES_NEXT_CACHE,
  copyWorthStoring,
  FORGET_COPIES_MESSAGE,
  newestCopy,
  PageAnswer,
  pageAnswerOf,
  shellAssets,
} from '~/utils/offline-pages'

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry | string>
}

/** The Background Sync event; not in TypeScript's worker types because it is Chrome-only. */
interface SyncEvent extends ExtendableEvent {
  readonly tag: string
}

/** Failures worth another background attempt. A dead session needs the resident instead. */
const RETRY_IN_BACKGROUND: readonly ErrorCode[] = ['NETWORK', 'SERVER_ERROR', 'UNKNOWN']

// The first version on a phone takes over the page that installed it: that
// first visit, made with signal before going to site, must already leave the
// phone ready for a day without it. A later version waits (`APPLY_UPDATE_MESSAGE`).
clientsClaim()

/** Every build file of this version, as the build lists them. Named once: the list is written in here. */
const PRECACHE = self.__WB_MANIFEST

/** The same files, by path. */
const BUILD_FILES = new Set(
  PRECACHE.map(
    (entry) => new URL(typeof entry === 'string' ? entry : entry.url, self.location.href).pathname,
  ),
)

/**
 * The build files, stored on install and served from here. Driven by hand
 * rather than by `precacheAndRoute`: when this version takes over, an old copy
 * of a field page with nothing to replace it saves the old files it needs
 * before they are cleaned out (`takeOverFieldPages`).
 */
const precache = new PrecacheController()
precache.addToCacheList(PRECACHE)
registerRoute(new PrecacheRoute(precache))
cleanupOutdatedCaches()

/**
 * An old build file an older copy of a field page needs: set apart when this
 * version took over, or still in the precache when its cleanup did not run.
 */
async function keptFile(path: string): Promise<Response | undefined> {
  return (
    (await caches.match(path, { cacheName: FIELD_PAGES_FILES_CACHE })) ??
    (await caches.match(path, { cacheName: cacheNames.precache, ignoreSearch: true }))
  )
}

// A build file this version does not have: the kept one, else the network. Never stored here.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith(BUILD_ASSETS_PREFIX),
  async ({ request, url }) => (await keptFile(url.pathname)) ?? fetch(request),
)

/**
 * The last sign-out on this phone. A copy of a page fetched before it carries
 * the person who left: it is never stored, and one stored meanwhile is dropped.
 */
let forgottenAt = 0
const fetchedBeforeSignOut = (startedAt: number) => startedAt < forgottenAt

/** When the fetch behind a cache write started, as `requestWillFetch` noted it. */
function startedAtOf(state: PluginState | undefined): number {
  const startedAt: unknown = state?.startedAt
  return typeof startedAt === 'number' ? startedAt : 0
}

/** The build files a copy of a page needs that this version does not store. */
async function missingFiles(page: Response): Promise<string[]> {
  return shellAssets(await page.clone().text()).filter((path) => !BUILD_FILES.has(path))
}

/** Whether a copy of a page was built by this version: every file it needs to start is stored here. */
async function runsHere(page: Response): Promise<boolean> {
  return (await missingFiles(page)).length === 0
}

/** Whether a copy of a page can start here: built by this version, or its old files were kept. */
async function startsHere(page: Response): Promise<boolean> {
  const missing = await missingFiles(page)
  return (await Promise.all(missing.map(keptFile))).every(Boolean)
}

/**
 * What the server answered for a field page. A navigation's redirect does not
 * say where it goes, so the page is asked again, following it.
 */
async function answerOf(request: Request, response: Response): Promise<PageAnswer> {
  if (response.type !== 'opaqueredirect') return pageAnswerOf(response)
  try {
    return pageAnswerOf(await fetch(request.url, { credentials: 'same-origin', cache: 'no-store' }))
  } catch {
    return PageAnswer.FAILED
  }
}

/** Stores a copy, unless a sign-out came since it was fetched — then or while it was being written. */
async function keepCopy(
  cache: Cache,
  page: string,
  copy: Response,
  startedAt: number,
): Promise<void> {
  if (fetchedBeforeSignOut(startedAt)) return
  await cache.put(page, copy)
  if (fetchedBeforeSignOut(startedAt)) await cache.delete(page)
}

/** The newest copy of a page in a cache, whatever query it was stored with (`newestCopy`). */
async function newestStored(cache: Cache, page: string): Promise<Response | undefined> {
  const requests = await cache.keys(page, { ignoreSearch: true })
  const copies = await Promise.all(
    requests.map(async (request) => {
      const response = await cache.match(request)
      return { url: request.url, date: response?.headers.get('date') ?? null, response }
    }),
  )
  return newestCopy(copies)?.response
}

/**
 * Makes `copy` the one copy of `page`, under the page itself: stored first, and
 * only then are the copies older versions kept under a query (`/?k=…`) dropped.
 */
async function settleCopy(
  cache: Cache,
  page: string,
  copy: Response,
  startedAt: number,
): Promise<void> {
  await keepCopy(cache, page, copy, startedAt)
  for (const request of await cache.keys(page, { ignoreSearch: true })) {
    if (new URL(request.url).search) await cache.delete(request)
  }
}

/**
 * Lets go of the old build files no copy needs any more: a fresh copy replaced
 * the old one, or there is none.
 */
async function pruneKeptFiles(): Promise<void> {
  const needed = new Set<string>()
  if (await caches.has(FIELD_PAGES_CACHE)) {
    const current = await caches.open(FIELD_PAGES_CACHE)
    for (const request of await current.keys()) {
      const copy = await current.match(request)
      if (copy) for (const path of await missingFiles(copy)) needed.add(path)
    }
  }
  if (needed.size === 0) {
    await caches.delete(FIELD_PAGES_FILES_CACHE)
    return
  }
  const kept = await caches.open(FIELD_PAGES_FILES_CACHE)
  for (const request of await kept.keys()) {
    if (!needed.has(new URL(request.url).pathname)) await kept.delete(request)
  }
}

/** The page is no longer this person's: every copy of it goes, and the files only it needed. */
async function dropCopies(page: string): Promise<void> {
  await Promise.all(
    [FIELD_PAGES_CACHE, FIELD_PAGES_NEXT_CACHE].map(async (name) =>
      (await caches.open(name)).delete(page, { ignoreSearch: true }),
    ),
  )
  await pruneKeptFiles()
}

registerRoute(
  // Navigations and the warm-up fetches the page makes to store a copy.
  ({ url, sameOrigin }) => sameOrigin && FIELD_PAGES.some((page) => page === url.pathname),
  // The stored copy at once, refreshed behind it: with weak signal, waiting for
  // the network first cost seconds of white screen on every open.
  new StaleWhileRevalidate({
    cacheName: FIELD_PAGES_CACHE,
    plugins: [
      {
        // One copy per page, under the page itself, whatever query it was opened with
        // (`/?k=…&p=…` from a reminder is the same page): looked up exactly, never by the
        // order copies were stored in.
        cacheKeyWillBeUsed: async ({ request }) => new URL(request.url).pathname,
        requestWillFetch: async ({ request, state }) => {
          if (state) state.startedAt = Date.now()
          return request
        },
        cacheWillUpdate: async ({ request, response, state }) => {
          const answer = await answerOf(request, response)
          // Sent somewhere else now (another role, another home): the copy would keep opening
          // the old screen. Sent to sign in, it stays: recording without signal still works.
          if (answer === PageAnswer.MOVED) await dropCopies(new URL(request.url).pathname)
          const keep =
            copyWorthStoring(response) &&
            !fetchedBeforeSignOut(startedAtOf(state)) &&
            (await runsHere(response))
          return keep ? response : null
        },
        cacheDidUpdate: async ({ request, state }) => {
          // A sign-out came while it was being written: it is the last person's page.
          if (fetchedBeforeSignOut(startedAtOf(state)))
            await dropCopies(new URL(request.url).pathname)
          // A fresh copy replaced an older one: the old files it needed go.
          else await pruneKeptFiles()
        },
        // A copy that cannot start here — its files gone — is never served: the network is asked.
        cachedResponseWillBeUsed: async ({ cachedResponse }) =>
          cachedResponse && (await startsHere(cachedResponse)) ? cachedResponse : null,
      },
    ],
  }),
)

/**
 * Installing: a copy of each field page built by this same version, kept apart
 * until it takes over, fetched with the person's cookies. Only a redirect speaks
 * for the person: to sign in, there is nothing to stage and the copy already on
 * the phone is kept when this version takes over; anywhere else, the page is no
 * longer theirs. A server error, no signal or a page from another build (a
 * deploy in between) fails the install, tried again at the next check: the old
 * version and its copy keep working meanwhile.
 */
async function stageFieldPages(): Promise<void> {
  const startedAt = Date.now()
  // Nothing left from an earlier install that never took over: only this version's copy.
  await caches.delete(FIELD_PAGES_NEXT_CACHE)
  const next = await caches.open(FIELD_PAGES_NEXT_CACHE)
  for (const page of FIELD_PAGES) {
    const response = await fetch(page, { credentials: 'same-origin', cache: 'no-store' })
    const answer = pageAnswerOf(response)
    if (answer === PageAnswer.FAILED) throw new Error(`${page} answered ${response.status}.`)
    if (answer === PageAnswer.MOVED) await dropCopies(page)
    if (answer !== PageAnswer.PAGE) continue
    if (!(await runsHere(response))) throw new Error(`${page} comes from another build.`)
    await keepCopy(next, page, response, startedAt)
  }
}

/**
 * Taking over: a staged copy that runs on this version replaces the old one —
 * stored first, the old ones dropped after. With none — nobody was signed in
 * when this version installed — the newest old copy stays, under the page
 * itself, and the old build files it needs are kept before this version cleans
 * them out: whoever had the page without signal still has it, on its own
 * version, until a fresh copy comes with signal.
 */
async function takeOverFieldPages(): Promise<void> {
  const startedAt = Date.now()
  const [current, next] = await Promise.all([
    caches.open(FIELD_PAGES_CACHE),
    caches.open(FIELD_PAGES_NEXT_CACHE),
  ])
  const kept = await caches.open(FIELD_PAGES_FILES_CACHE)
  for (const page of FIELD_PAGES) {
    const staged = await next.match(page)
    if (staged && (await runsHere(staged))) {
      await settleCopy(current, page, staged, startedAt)
      continue
    }
    const old = await newestStored(current, page)
    if (!old) continue
    const missing = await missingFiles(old)
    await settleCopy(current, page, old, startedAt)
    for (const path of missing) {
      if (await kept.match(path)) continue
      const file = await caches.match(path, { cacheName: cacheNames.precache, ignoreSearch: true })
      if (file) await kept.put(path, file)
    }
  }
  await caches.delete(FIELD_PAGES_NEXT_CACHE)
  await pruneKeptFiles()
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all([precache.install(event), stageFieldPages()]))
})
self.addEventListener('activate', (event) => {
  // The old files an old copy needs are kept first; only then does this version clean out
  // what it does not use. Should keeping them fail, nothing is cleaned until the next version.
  event.waitUntil(takeOverFieldPages().then(() => precache.activate(event)))
})

/**
 * A page found a moment where reloading loses nothing: the waiting version
 * takes over, and that page reloads into it. Only when it is the one window
 * open: any other — a tab still on the old version, which reloads itself the
 * moment a new one takes over, or one recording — keeps it waiting.
 */
async function takeOverIfAlone(): Promise<void> {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  if (windows.length <= 1) await self.skipWaiting()
}

self.addEventListener('message', (event) => {
  const data: unknown = event.data
  if (typeof data !== 'object' || data === null || !('type' in data)) return
  if (data.type === APPLY_UPDATE_MESSAGE) event.waitUntil(takeOverIfAlone())
  if (data.type === FORGET_COPIES_MESSAGE) {
    forgottenAt = Date.now()
    // Said back: the page deletes the copies only once no write in flight can bring one back.
    event.ports[0]?.postMessage(FORGET_COPIES_MESSAGE)
  }
})

async function sendQueued(): Promise<void> {
  const store = createOutboxStore()
  // Only the reports of whoever is signed in on this phone: the server credits
  // a report to the session that sends it. Nobody signed in, nothing to send.
  const ownerId = await store.readOwner()
  if (!ownerId) return

  const result = await runExclusive(self.navigator.locks, () =>
    syncOutbox(store, createOutboxGateway(), ownerId),
  )

  const pages = await self.clients.matchAll({ type: 'window' })
  for (const page of pages) page.postMessage({ type: OUTBOX_SYNCED_MESSAGE })

  // Rejecting asks the browser to try again later, with its own backoff.
  if (
    (result?.stoppedBy && RETRY_IN_BACKGROUND.includes(result.stoppedBy)) ||
    (result?.unpublished ?? 0) > 0
  ) {
    throw new Error('Some reports are still waiting; the browser will retry.')
  }
}

self.addEventListener('sync', (event) => {
  const sync = event as SyncEvent
  if (sync.tag === OUTBOX_SYNC_TAG) sync.waitUntil(sendQueued())
})

/** The app's icon, as the manifest lists it. */
const NOTIFICATION_ICON = '/icon-192.png'

/**
 * Shown for a push that does not read as one of ours. Something is always
 * shown: a push that shows nothing gets the subscription cancelled by Safari.
 */
const FALLBACK_MESSAGE: PushMessage = { title: APP_BRANDING.name, body: '', url: '/' }

function readMessage(data: PushMessageData | null): PushMessage {
  try {
    const parsed = PushMessageSchema.safeParse(data?.json())
    return parsed.success ? parsed.data : FALLBACK_MESSAGE
  } catch {
    // Not JSON at all.
    return FALLBACK_MESSAGE
  }
}

self.addEventListener('push', (event) => {
  const message = readMessage(event.data)
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(message.title, {
        body: message.body,
        icon: NOTIFICATION_ICON,
        // The same reminder twice replaces itself instead of piling up.
        tag: message.tag,
        data: { url: message.url },
      }),
      // A push means signal: what waits on the phone can go out now. Never throws.
      registerOutboxSync(self.registration),
    ]),
  )
})

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    renewPushSubscription(
      self.registration.pushManager,
      event.oldSubscription,
      event.newSubscription,
    ).catch(() => {
      // Not through (no signal, no session): the app sends it the next time it opens.
    }),
  )
})

/** Where a tapped notification leads: its own path, checked again, or home. */
function notificationUrl(data: unknown): URL {
  const url = PushMessageSchema.shape.url.safeParse((data as { url?: unknown } | null)?.url)
  return new URL(url.success ? url.data : '/', self.location.origin)
}

/**
 * Brings the app forward. Already open: focused where it is — preferably on
 * the notification's page — and told a notification was opened, so a notice
 * that just arrived shows. Never reloaded nor sent elsewhere: the report screen
 * or an office report may be recording, and either would lose it. Closed:
 * opened on the notification's page.
 */
async function openApp(url: URL): Promise<void> {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const open = windows.find((client) => new URL(client.url).pathname === url.pathname) ?? windows[0]
  if (open) {
    try {
      await open.focus()
      open.postMessage({ type: NOTIFICATION_OPENED_MESSAGE })
      return
    } catch {
      // The browser would not focus it: open the app anew instead.
    }
  }
  await self.clients.openWindow(url.href)
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(openApp(notificationUrl(event.notification.data)))
})
