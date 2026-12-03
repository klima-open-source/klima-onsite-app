import { InventoryPageQuerySchema } from '~/features/inventory/schemas'
import { apiError } from '~~/server/utils/api-error'
import { findMyProject, listBalances } from '~~/server/utils/inventory-repository'
import { parseOrRefuse, requireUser } from '~~/server/utils/request'

/** The stock of each item of the caller's obra, from confirmed movements only, a page at a time. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:read')

  const page = parseOrRefuse(InventoryPageQuerySchema, getQuery(event))
  const project = await findMyProject(event, requireUser(event).id)
  if (!project) throw apiError('FORBIDDEN', 'No tienes una obra asignada.')

  return listBalances(event, project.projectId, page)
})
