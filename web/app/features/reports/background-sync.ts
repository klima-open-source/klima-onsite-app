/**
 * Asks the browser to wake the service worker and empty the outbox as soon as
 * there is signal — even if the app is closed by then. Chrome on Android does
 * this; Safari on iPhone does not, and there the outbox is emptied the next
 * time the app is opened with signal.
 */
import { OUTBOX_SYNC_TAG } from '~/features/reports/sync-lock'

/** `registration.sync` is not in TypeScript's DOM types: it is Chrome-only. */
interface SyncCapableRegistration {
  sync?: { register: (tag: string) => Promise<void> }
}

/**
 * Asks it of this registration: the page's, or the service worker's own.
 * Resolves to whether the browser accepted; never throws.
 */
export async function registerOutboxSync(
  registration: ServiceWorkerRegistration,
): Promise<boolean> {
  const { sync } = registration as SyncCapableRegistration
  if (!sync) return false

  try {
    await sync.register(OUTBOX_SYNC_TAG)
    return true
  } catch {
    // Refused (e.g. permission revoked). Opening the app still sends.
    return false
  }
}

/** From the page. Resolves to whether the browser accepted the request. */
export async function requestBackgroundSync(): Promise<boolean> {
  if (!('serviceWorker' in navigator)) return false
  return registerOutboxSync(await navigator.serviceWorker.ready)
}
