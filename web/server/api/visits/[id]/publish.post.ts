import { publishVisit } from '~~/server/utils/publish-visit'
import { requireIdParam } from '~~/server/utils/request'
import { checkVisitAlerts } from '~~/server/utils/visit-alerts'

/**
 * Posts a closed visit, with its files, to the Discord thread of its farm. The author only. It
 * answers `no_channel` when there is nowhere to post it (the visit stays saved, and the phone has
 * nothing left to do); a Discord that fails is an error the phone tries again, never a reason to
 * redo anything. Once it is published, the robot evaluates every rule of the visit and posts what it
 * must to the auditors (`checkVisitAlerts`): always the same fixed wait, never an error, so nothing in
 * the answer or its time says an alert exists; what does not fit, the daily sweep finishes.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)
  const outcome = await publishVisit(event, visitId)
  await checkVisitAlerts(event, visitId)

  return { outcome }
})
