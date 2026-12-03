import { logger } from '~/core/logger'
import { PhotoFrameField } from '~/features/fotograma/rules'
import { NewPhotoFrameSchema } from '~/features/fotograma/schemas'
import { correctedCapturedAt } from '~/features/reports/moments'
import { afterResponse } from '~~/server/utils/after-response'
import { readPhotoUpload } from '~~/server/utils/photo-upload'
import { addFrame } from '~~/server/utils/photos-repository'
import { publishFrameAndCatchUp } from '~~/server/utils/publish-photo-frame'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'

/**
 * Adds a frame to a point: whoever reports on the obra (resident, SST, storekeeper). One photo per request, and the
 * same one sent again is the same frame. The phone says what time it believes it is as it sends: a capture time
 * written by a wrong clock is moved by the error, and what the phone said is not kept. The day it counts for is the
 * database's, from that time.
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
  })

  const saved = await addFrame(event, pointId, {
    id: frame.id,
    framing: frame.framing,
    capturedAt: correctedCapturedAt(frame.capturedAt, frame.clientNow ?? null, new Date()),
    photo: upload.photo,
  })

  afterResponse(
    event,
    publishFrameAndCatchUp(event, saved).catch((err: unknown) => {
      logger.error('photos', err)
    }),
  )

  setResponseStatus(event, 204)
  return null
})
