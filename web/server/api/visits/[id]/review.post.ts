import { requireIdParam } from '~~/server/utils/request'
import { reviewVisit } from '~~/server/utils/visit-review'

/**
 * Reads the voice notes and typed text of a visit, saves what Claude made of them, and says which
 * of the five points are still missing. It answers «unavailable» when it could not (Groq or Claude
 * down or slow) and the visit is read again before it is posted: never a reason to redo anything.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  return reviewVisit(event, requireIdParam(event))
})
