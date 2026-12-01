import { PushSubscriptionSchema } from '~/features/reports/schemas'
import { deletePushSubscription } from '~~/server/utils/reports-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/** In the body, not the URL: an endpoint is as good as an address, and URLs end up in logs. */
const BodySchema = PushSubscriptionSchema.pick({ endpoint: true })

/** Stops reminders on one of the caller's phones. Anyone else's subscription is left alone. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const { endpoint } = parseOrRefuse(BodySchema, await readBody(event))

  await deletePushSubscription(event, endpoint)

  setResponseStatus(event, 204)
  return null
})
