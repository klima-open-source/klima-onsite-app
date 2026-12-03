import { logger } from '~/core/logger'
import { afterResponse } from '~~/server/utils/after-response'
import { findPublishable, reopenPublication } from '~~/server/utils/photos-repository'
import { publishFrameAndCatchUp } from '~~/server/utils/publish-photo-frame'
import { requireIdParam } from '~~/server/utils/request'

/**
 * «Publicar de nuevo»: an admin reopens a frame that was set aside — it failed to post five times, or it was too old
 * to be posted — and it is posted now, after the answer. The database records who reopened it and when; the same
 * post-once rules apply (it is claimed first), so asking twice posts once.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:manage')

  const frameId = requireIdParam(event)
  await reopenPublication(event, frameId)

  const frame = await findPublishable(event, frameId)
  if (frame) {
    afterResponse(
      event,
      publishFrameAndCatchUp(event, frame).catch((err: unknown) => {
        logger.error('photos', err)
      }),
    )
  }

  setResponseStatus(event, 204)
  return null
})
