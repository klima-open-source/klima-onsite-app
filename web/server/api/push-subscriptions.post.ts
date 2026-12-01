import { PushSubscriptionRequestSchema } from '~/features/reports/schemas'
import { replacePushSubscription, savePushSubscription } from '~~/server/utils/reports-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * Saves the subscription of the phone someone turned reminders on in, so the
 * reminders robot can reach it. Sending the same one again changes nothing.
 * With `replaces` — a subscription the browser renewed on its own — it takes
 * the old one's place, and only if the old one was the caller's.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const { replaces, ...subscription } = parseOrRefuse(
    PushSubscriptionRequestSchema,
    await readBody(event),
  )

  if (replaces) await replacePushSubscription(event, replaces, subscription)
  else await savePushSubscription(event, subscription)

  setResponseStatus(event, 204)
  return null
})
