import { logger } from '~/core/logger'
import { PhotoFrameField } from '~/features/fotograma/rules'
import { NewPhotoFrameSchema } from '~/features/fotograma/schemas'
import { correctedCapturedAt } from '~/features/reports/moments'
import { afterResponse } from '~~/server/utils/after-response'
import { readPhotoUpload } from '~~/server/utils/photo-upload'
import { addFrame, setReference } from '~~/server/utils/photos-repository'
import { publishFrameAndCatchUp } from '~~/server/utils/publish-photo-frame'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/**
 * Adds a frame to a point: whoever reports on the obra (resident, SST, storekeeper). One photo per request, and the
 * same one sent again is the same frame. The phone says what time it believes it is as it sends, and a capture
 * time written by a wrong clock is moved by the error — exactly what the reports do (`reports/index.post.ts`). The
 * day it counts for is the database's: the server's own time for a frame sent soon after it was taken, the phone's
 * capture time only for one that waited in the outbox.
 *
 * `useAsReference` makes it the point's reference photo too (the resident, or an admin).
 *
 * If it is the first of its day it is posted to the obra's Discord thread after the answer: a failure there never
 * fails the upload, and the frame is tried again with the next one.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('photos:capture')

  const pointId = requireIdParam(event)
  const upload = await readPhotoUpload(event, PhotoFrameField.FILE)
  const frame = parseOrRefuse(NewPhotoFrameSchema, {
    id: upload.text(PhotoFrameField.ID),
    framing: upload.text(PhotoFrameField.FRAMING),
    capturedAt: upload.text(PhotoFrameField.CAPTURED_AT),
    clientNow: upload.text(PhotoFrameField.CLIENT_NOW),
    useAsReference: upload.text(PhotoFrameField.USE_AS_REFERENCE),
  })

  const saved = await addFrame(event, pointId, {
    id: frame.id,
    framing: frame.framing,
    capturedAt: correctedCapturedAt(frame.capturedAt, frame.clientNow ?? null, new Date()),
    photo: upload.photo,
  })

  // The resident asked for this photo to be the reference: the database lets only her (or an admin) do it. The
  // same request sent again does it again, harmlessly. The frame is stored whatever happens here: a refusal of
  // the reference is logged, and never makes the phone think the photo was not sent.
  if (frame.useAsReference) {
    await setReference(event, pointId, frame.id).catch((err: unknown) => {
      logger.error('photos', err)
    })
  }

  // Null: stored by an earlier try and not readable by her any more — nothing left to post from here.
  if (saved) {
    afterResponse(
      event,
      publishFrameAndCatchUp(event, saved).catch((err: unknown) => {
        logger.error('photos', err)
      }),
    )
  }

  setResponseStatus(event, 204)
  return null
})
