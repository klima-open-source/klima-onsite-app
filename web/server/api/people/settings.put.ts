import { ClaimSwitchesSchema } from '~/features/people/schemas'
import { setClaimSwitches } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Opens or closes the claims and says whether the project's code is required. Closed until the office opens it, and
 * the code is never turned off in production (the place's id is no secret). Every change is kept, with who made it.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:settings')

  requireJson(event)
  await setClaimSwitches(event, parseOrRefuse(ClaimSwitchesSchema, await readBody(event)))

  setResponseStatus(event, 204)
  return null
})
