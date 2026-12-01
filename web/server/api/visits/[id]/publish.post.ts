import { requireIdParam } from '~~/server/utils/request'
import { publishVisit } from '~~/server/utils/publish-visit'

/**
 * Posts a closed visit, with its files, to the Discord thread of its farm. The author only. It
 * answers `no_channel` when there is nowhere to post it (the visit stays saved, and the phone has
 * nothing left to do); a Discord that fails is an error the phone tries again, never a reason to
 * redo anything.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const outcome = await publishVisit(event, requireIdParam(event))

  return { outcome }
})
