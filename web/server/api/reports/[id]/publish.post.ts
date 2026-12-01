import { publishReport } from '~~/server/utils/publish-report'
import { requireIdParam, requireUser } from '~~/server/utils/request'

/** Posts a saved report, with its files, to the project's Discord thread. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const outcome = await publishReport(event, requireIdParam(event), requireUser(event).id)

  return { outcome }
})
