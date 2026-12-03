import { SyncQuerySchema } from '~/features/inventory/schemas'
import { listSyncRows } from '~~/server/utils/inventory-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * The office's list: every confirmed movement with how its hand-off to the external inventory platform stands.
 * `unsent=true` keeps what has not been sent (pending, failed or not configured). Read-only.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:sync')

  return listSyncRows(event, parseOrRefuse(SyncQuerySchema, getQuery(event)))
})
