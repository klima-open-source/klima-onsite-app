import { RejectSchema } from '~/features/people/schemas'
import { rejectClaim } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

/**
 * Turns the claim down («No es de aquí»). The reason is one of a closed list the screen offers; the database keeps
 * none of it, so it is checked and not passed on.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:approve')

  requireJson(event)
  const claimId = requireIdParam(event)
  parseOrRefuse(RejectSchema, await readBody(event))
  await rejectClaim(event, claimId)

  setResponseStatus(event, 204)
  return null
})
