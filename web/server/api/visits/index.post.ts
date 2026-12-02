import { correctedCapturedAt } from '~/features/reports/moments'
import { VisitOpenRequestSchema } from '~/features/visits/schemas'
import { afterResponse } from '~~/server/utils/after-response'
import { parseOrRefuse } from '~~/server/utils/request'
import { checkVisitAlerts } from '~~/server/utils/visit-alerts'
import { openVisit } from '~~/server/utils/visits-repository'

/**
 * Opens a visit. The phone may send the same one more than once — it retries whenever an
 * answer does not arrive — and every repeat is a no-op. The phone says what time it
 * believes it is as it sends; if its clock is off, the opening time is moved by the error
 * and what the phone said is kept. Where the phone is does not travel: a visit is never
 * opened, or refused, for it, and the body is never logged. Once it is saved, the answer goes out
 * at once and the rules of an opening (the hour, the zone, the phone's clock) are evaluated and posted
 * to the auditors after it (`checkVisitAlerts`, kept alive by the platform): nothing in the answer, its
 * errors or its time depends on them, and what fails the daily sweep finishes.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const { clientNow, ...visit } = parseOrRefuse(VisitOpenRequestSchema, await readBody(event))

  const openedAt = correctedCapturedAt(visit.openedAt, clientNow ?? null, new Date())
  const clientOpenedAt = openedAt === visit.openedAt ? null : visit.openedAt

  await openVisit(event, { ...visit, openedAt, clientOpenedAt })
  afterResponse(event, checkVisitAlerts(event, visit.id))

  setResponseStatus(event, 204)
  return null
})
