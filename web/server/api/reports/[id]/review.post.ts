import { ReviewRequestSchema } from '~/features/reports/schemas'
import { reviewReport } from '~~/server/utils/report-review'
import { parseOrRefuse, requireIdParam, requireUser } from '~~/server/utils/request'

/**
 * Reads a saved report's voice notes, typed text and photos, saves what Claude
 * made of them, and says what is still missing. The body is optional: without
 * one, what the resident typed before is left as it is.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const user = requireUser(event)
  const reportId = requireIdParam(event)

  const body: unknown = await readBody(event)
  const request = body == null ? null : parseOrRefuse(ReviewRequestSchema, body)

  return reviewReport(event, reportId, user.id, request?.residentText)
})
