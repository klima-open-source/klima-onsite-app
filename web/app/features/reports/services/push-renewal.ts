/**
 * Keeps reminders arriving when the browser renews a phone's subscription on
 * its own (`pushsubscriptionchange`): the new one goes to the server with the
 * old one's address, and the server puts it in the old one's place — only if
 * the old one was the signed-in person's.
 *
 * Runs in the service worker, so it uses only what a worker has — `fetch` with
 * the session cookie, through ofetch, like the outbox gateway — and nothing
 * from Nuxt. When it does not get through, the app sends the subscription
 * again the next time it opens (`usePushReminders`).
 */
import type { PushSubscriptionRequest } from '~/features/reports/schemas'
import { ofetch } from 'ofetch'
import { ReportsEndpoint } from '~/features/reports/endpoints'
import { PushSubscriptionSchema } from '~/features/reports/schemas'

export async function renewPushSubscription(
  pushManager: PushManager,
  previous: PushSubscription | null,
  renewed: PushSubscription | null,
): Promise<void> {
  // Without the old one nothing proves whose the new one is: the app sends it when it opens.
  if (!previous) return

  const key = previous.options.applicationServerKey
  const next =
    renewed ??
    (key ? await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) : null)
  if (!next) return

  const body: PushSubscriptionRequest = {
    ...PushSubscriptionSchema.parse(next.toJSON()),
    replaces: previous.endpoint,
  }
  // Same origin, so the session cookie goes along on its own.
  await ofetch(ReportsEndpoint.PUSH_SUBSCRIPTIONS, {
    method: 'POST',
    credentials: 'same-origin',
    body,
  })
}
