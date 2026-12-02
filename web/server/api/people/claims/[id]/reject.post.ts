import { RejectSchema } from '~/features/people/schemas'
import { rejectClaim } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

/**
 * Turns the claim down («No es de aquí»). The reason is one of a closed list the screen offers; the database keeps it
 * with the decision, for the office. The person who claimed is told only that it was not approved.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:approve')

  requireJson(event)
  const claimId = requireIdParam(event)
  const { reason } = parseOrRefuse(RejectSchema, await readBody(event))
  await rejectClaim(event, claimId, reason)

  setResponseStatus(event, 204)
  return null
})
