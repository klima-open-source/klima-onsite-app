import { ClaimLimitsSchema } from '~/features/people/schemas'
import { setClaimLimits } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/** Changes the limits of the queue. The database holds the bounds of each and refuses what is out of them. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:settings')

  requireJson(event)
  await setClaimLimits(event, parseOrRefuse(ClaimLimitsSchema, await readBody(event)))

  setResponseStatus(event, 204)
  return null
})
