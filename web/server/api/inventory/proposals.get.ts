import { listProposals } from '~~/server/utils/inventory-repository'
import { listMyAccountIds } from '~~/server/utils/reports-repository'

/**
 * The movements the person's dictations proposed and she has not decided yet, and how many of her recent dictations
 * could not be read yet. «Hers» is by person: every account she has held.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:record')

  return listProposals(event, await listMyAccountIds(event))
})
