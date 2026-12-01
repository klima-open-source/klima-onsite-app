/**
 * What the phone keeps so the app works with no signal, and how to drop it.
 * The page names and cache live in `offline-pages.ts`, shared with the worker.
 */
import {
  FIELD_PAGES_CACHE,
  FIELD_PAGES_FILES_CACHE,
  FIELD_PAGES_NEXT_CACHE,
  FORGET_COPIES_MESSAGE,
} from '~/utils/offline-pages'

export const PROJECTS_STORAGE_KEY = 'klima:projects'
export const NOTICES_STORAGE_KEY = 'klima:notices'

/** How long a sign-out waits for each service worker to answer; an older one never does. */
const FORGET_ANSWER_MS = 1_000

/**
 * Removes the copies that belong to the signed-in person: the saved pages
 * (which carry their session) — also the copy a new version keeps until it
 * takes over, and the old build files kept for them —, their project list and
 * their notices. Called on sign-out, so the next person to pick up the phone
 * does not open the app as the last one.
 *
 * The outbox is deliberately left alone: unsent reports must survive a
 * sign-out. So are «Entendido» not sent yet: they are kept per person, and go
 * out when that person signs in again.
 */
export async function forgetOfflineCopies(): Promise<void> {
  if (!import.meta.client) return

  localStorage.removeItem(PROJECTS_STORAGE_KEY)
  localStorage.removeItem(NOTICES_STORAGE_KEY)
  await stopStoringCopies()
  if ('caches' in window) {
    await Promise.all(
      [FIELD_PAGES_CACHE, FIELD_PAGES_NEXT_CACHE, FIELD_PAGES_FILES_CACHE].map((name) =>
        caches.delete(name),
      ),
    )
  }
}

/**
 * Tells the app's service workers — the one in charge, and one installing or
 * waiting — that no copy of a page fetched before now may be stored, and waits
 * for each to say so. Only then are the copies deleted: a refresh already on its
 * way cannot bring one back afterwards.
 */
async function stopStoringCopies(): Promise<void> {
  let registration: ServiceWorkerRegistration | undefined
  try {
    registration =
      'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
  } catch {
    // Service workers are off in this browser: nothing stores copies.
    return
  }
  const workers = [registration?.installing, registration?.waiting, registration?.active].filter(
    (worker): worker is ServiceWorker => !!worker,
  )
  await Promise.all(
    workers.map(
      (worker) =>
        new Promise<void>((resolve) => {
          const channel = new MessageChannel()
          const timer = setTimeout(resolve, FORGET_ANSWER_MS)
          channel.port1.onmessage = () => {
            clearTimeout(timer)
            resolve()
          }
          worker.postMessage({ type: FORGET_COPIES_MESSAGE }, [channel.port2])
        }),
    ),
  )
}
