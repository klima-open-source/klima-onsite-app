import { listUnreadRecipients } from '~~/server/utils/notices-repository'
import { requireIdParam } from '~~/server/utils/request'

/** Who has not confirmed the notice yet, by name. */
export default defineEventHandler(async (event): Promise<string[]> => {
  event.context.requirePermission('notices:send')

  return listUnreadRecipients(event, requireIdParam(event))
})
