import { ApproveSchema } from '~/features/people/schemas'
import { approveClaim } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

/**
 * Approves the claim with the role the approver gives (she may change the one asked, within what she may give).
 * Whether this caller may decide this claim, and give this role, is the database's call: «not yours» and «no such
 * claim» answer the same.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:approve')

  requireJson(event)
  const claimId = requireIdParam(event)
  const { role } = parseOrRefuse(ApproveSchema, await readBody(event))
  await approveClaim(event, claimId, role)

  setResponseStatus(event, 204)
  return null
})
