import { publishVisit } from '~~/server/utils/publish-visit'
import { requireIdParam } from '~~/server/utils/request'
import { checkVisitAlerts } from '~~/server/utils/visit-alerts'

/**
 * Posts a closed visit, with its files, to the Discord thread of its farm. The author only. It
 * answers `no_channel` when there is nowhere to post it (the visit stays saved, and the phone has
 * nothing left to do); a Discord that fails is an error the phone tries again, never a reason to
 * redo anything. Once it is published, the robot evaluates every rule of the visit, after the
 * answer went out: the technician never waits for it, and nothing in the answer says it exists.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)
  const outcome = await publishVisit(event, visitId)
  event.waitUntil(checkVisitAlerts(event, visitId))

  return { outcome }
})
