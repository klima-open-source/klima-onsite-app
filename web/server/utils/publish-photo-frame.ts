/**
 * Posts the first frame of a day to the obra's Discord thread: one line, «Foto del día · <punto> · <fecha>», who took
 * it as the reports show the author, and the photo. The same bot, the same client and the same nonce approach as the
 * reports (`publish-report.ts`): a frame goes out at most once — it is marked published when it does, and a retry
 * after a post that Discord took but whose answer was lost gets the message it already has back (`messageNonce`).
 *
 * It never fails the upload that started it (`afterResponse`). A frame that did not go out stays unpublished, and the
 * next frame of the obra tries it again, a few at a time: that is its retry.
 */
import type { H3Event } from 'h3'
import type { PublishableFrame } from '~~/server/utils/photos-repository'
import { APP_TIME_ZONE } from '~/config/app'
import { logger } from '~/core/logger'
import { plain } from '~/features/reports/discord-message'
import { dayAndMonth } from '~/utils/date'
import { isDiscordConfigured, postToThread } from '~~/server/utils/discord'
import {
  downloadPhoto,
  findUnpublished,
  markFramePublished,
} from '~~/server/utils/photos-repository'

export enum FramePublishOutcome {
  PUBLISHED = 'published',
  ALREADY_PUBLISHED = 'already_published',
  /** Not the first of its day: it is kept, and never posted. */
  NOT_COVERING = 'not_covering',
  /** Nowhere to post it: no bot token, or the obra has no thread yet. */
  NO_CHANNEL = 'no_channel',
}

/** Earlier frames tried again with each new one, so one slow Discord never makes a long wait. */
const MAX_RETRIES_PER_FRAME = 3

export function frameMessage(frame: Pick<PublishableFrame, 'pointName' | 'takenAt' | 'takerName'>): string {
  return `Foto del día · ${plain(frame.pointName)} · ${dayAndMonth(frame.takenAt, APP_TIME_ZONE)}\n${plain(frame.takerName)}`
}

export async function publishFrame(event: H3Event, frame: PublishableFrame): Promise<FramePublishOutcome> {
  if (frame.published) return FramePublishOutcome.ALREADY_PUBLISHED
  if (!frame.firstOfDay) return FramePublishOutcome.NOT_COVERING
  if (!isDiscordConfigured(event) || frame.threadId === null) return FramePublishOutcome.NO_CHANNEL

  const photo = await downloadPhoto(event, frame.storagePath)
  const sent = await postToThread(
    event,
    frame.threadId,
    frameMessage(frame),
    [{ filename: 'foto-del-dia.jpg', data: photo }],
    `photo-frame:${frame.id}`,
  )
  await markFramePublished(event, frame.id, sent.id)
  return FramePublishOutcome.PUBLISHED
}

/** The frame, then the earlier ones of its obra that never went out. Only the first failure is the caller's. */
export async function publishFrameAndCatchUp(event: H3Event, frame: PublishableFrame): Promise<void> {
  await publishFrame(event, frame)
  const waiting = (await findUnpublished(event, frame.projectId, MAX_RETRIES_PER_FRAME + 1))
    .filter((earlier) => earlier.id !== frame.id)
    .slice(0, MAX_RETRIES_PER_FRAME)
  for (const earlier of waiting) {
    try {
      await publishFrame(event, earlier)
    } catch (err) {
      logger.error('photos', err)
    }
  }
}
