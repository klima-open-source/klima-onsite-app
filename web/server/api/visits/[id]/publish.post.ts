import { afterResponse } from '~~/server/utils/after-response'
import { publishVisit } from '~~/server/utils/publish-visit'
import { requireIdParam } from '~~/server/utils/request'
import { checkVisitAlerts } from '~~/server/utils/visit-alerts'

/**
 * Posts a closed visit, with its files, to the Discord thread of its farm. The author only. It
 * answers `no_channel` when there is nowhere to post it (the visit stays saved, and the phone has
 * nothing left to do); a Discord that fails is an error the phone tries again, never a reason to
 * redo anything. Once it is published, the answer goes out at once and the robot evaluates every
 * rule of the visit after it, posting what it must to the auditors (`checkVisitAlerts`, kept alive by
 * the platform): nothing in the answer, its errors or its time depends on it, and what fails the daily
 * sweep finishes.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)
  const outcome = await publishVisit(event, visitId)
  afterResponse(event, checkVisitAlerts(event, visitId))

  return { outcome }
})
