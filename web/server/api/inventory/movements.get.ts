import { APP_TIME_ZONE } from '~/config/app'
import { InventoryPageQuerySchema } from '~/features/inventory/schemas'
import { todayIn } from '~/utils/date'
import { apiError } from '~~/server/utils/api-error'
import { findMyProject, listDayMovements } from '~~/server/utils/inventory-repository'
import { parseOrRefuse, requireUser } from '~~/server/utils/request'

/** The movements confirmed today (Bogotá) in the caller's obra, newest first, a page at a time. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('inventory:read')

  const page = parseOrRefuse(InventoryPageQuerySchema, getQuery(event))
  const project = await findMyProject(event, requireUser(event).id)
  if (!project) throw apiError('FORBIDDEN', 'No tienes una obra asignada.')

  return listDayMovements(event, project.projectId, todayIn(APP_TIME_ZONE), page)
})
