import { ConfirmationSchema } from '~/features/inventory/schemas'
import { afterResponse } from '~~/server/utils/after-response'
import { applyConfirmation } from '~~/server/utils/inventory-repository'
import { pushPendingMovements } from '~~/server/utils/inventory-sync'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * «Guardar»: the proposals the person keeps, with the edits she made, and the ones she throws away. All or nothing, and
 * the same request sent again decides nothing twice. The model confirms nothing: only this does, and only for her own
 * proposals (the database insists).
 *
 * After the answer — never before, never waited for — what is confirmed and has not reached the external inventory
 * platform is handed to it (`inventory-connector.ts`): a failure there never changes what she confirmed.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:record')

  const confirmation = parseOrRefuse(ConfirmationSchema, await readBody(event))
  await applyConfirmation(event, confirmation)

  if (confirmation.confirm.length > 0) afterResponse(event, pushPendingMovements(event))

  setResponseStatus(event, 204)
  return null
})
