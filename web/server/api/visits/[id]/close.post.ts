import { correctedCapturedAt } from '~/features/reports/moments'
import { VisitCloseRequestSchema } from '~/features/visits/schemas'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'
import { closeVisit } from '~~/server/utils/visits-repository'

/**
 * Closes the visit. Closing again, or one the system already closed, does nothing and is
 * not an error. The time of the tap is corrected with the phone's clock error and what the
 * phone said is kept; the database never puts it before the opening nor ahead of the server.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)
  const { closedAt: claimed, clientNow } = parseOrRefuse(VisitCloseRequestSchema, await readBody(event))

  const closedAt = claimed === undefined ? null : correctedCapturedAt(claimed, clientNow ?? null, new Date())
  await closeVisit(event, visitId, closedAt, closedAt === claimed ? null : (claimed ?? null))

  setResponseStatus(event, 204)
  return null
})
