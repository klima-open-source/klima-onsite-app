import { apiError } from '~~/server/utils/api-error'
import { reopenPush } from '~~/server/utils/inventory-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * «Reintentar»: a movement whose hand-off to the platform failed for good (it reached its cap of tries, or the platform
 * refused it) goes back to pending, with its tries at zero, and the reopening is recorded — who and when. Only an admin,
 * and the database checks it again; only a failed one is reopened.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:sync')

  if (!(await reopenPush(event, requireIdParam(event)))) {
    throw apiError('CONFLICT', 'Este movimiento no está fallido: no hay nada que reabrir.')
  }

  setResponseStatus(event, 204)
  return null
})
