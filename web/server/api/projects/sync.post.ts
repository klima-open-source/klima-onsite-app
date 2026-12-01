import { apiError } from '~~/server/utils/api-error'
import { isSolarversoConfigured } from '~~/server/utils/solarverso'
import { syncSolarverso } from '~~/server/utils/sync-solarverso'

/**
 * Reads Solarverso now instead of waiting for the daily job: brings the project
 * list in line with it (links by id, Discord thread, then code) and adds the
 * projects it has under construction. Never removes or deactivates anything.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('projects:manage')
  if (!isSolarversoConfigured(event)) {
    throw apiError('SERVER_ERROR', 'La conexión con Solarverso no está configurada.')
  }

  return syncSolarverso(event)
})
