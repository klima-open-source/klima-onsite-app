/**
 * Posts the first frame of a day to the obra's Discord thread: one line, «Foto del día · <punto> · <fecha>», who took
 * it as the reports show the author, and the photo. The same bot and client as the reports (`publish-report.ts`).
 *
 * AT MOST ONCE. A frame is claimed first (`claim_photo_frame_publication`: an atomic step in the database that one
 * caller wins), posted, then marked. A claim older than 5 minutes — the caller died — may be taken again; that is
 * the one gap: a post Discord took whose mark never landed can be posted again after the claim goes stale, and
 * `messageNonce` (which Discord remembers for a few minutes) only covers the retry inside that time. A frame that
 * failed 5 times is set aside by the database and no longer retried; an admin may reopen it
 * (`reopen_photo_frame_publication`, recorded). A claim is released only when the post itself failed.
 *
 * It never fails the upload that started it (`afterResponse`). A frame that did not go out stays unpublished, and
 * the next frame of the obra tries the pending ones again, a few at a time, the least tried first. There is no
 * scheduled route for it: the reports have none for their own retries either (the phone retries them).
 */
import type { H3Event } from 'h3'
import type { PublishableFrame } from '~~/server/utils/photos-repository'
import { APP_TIME_ZONE } from '~/config/app'
import { logger } from '~/core/logger'
import { plain } from '~/features/reports/discord-message'
import { dayAndMonth } from '~/utils/date'
import { isDiscordConfigured, postToThread } from '~~/server/utils/discord'
import {
  claimPublication,
  downloadPhoto,
  findUnpublished,
  markFramePublished,
  releasePublication,
} from '~~/server/utils/photos-repository'

export enum FramePublishOutcome {
  PUBLISHED = 'published',
  ALREADY_PUBLISHED = 'already_published',
  /** Not the first of its day, or set aside: it is kept, and never posted. */
  NOT_COVERING = 'not_covering',
  /** Nowhere to post it: no bot token, or the obra has no thread yet. */
  NO_CHANNEL = 'no_channel',
  /** Another caller holds it: it is theirs to post. */
  NOT_CLAIMED = 'not_claimed',
}

/** Earlier frames tried again with each new one, so one slow Discord never makes a long wait. */
const MAX_RETRIES_PER_FRAME = 3

export function frameMessage(frame: Pick<PublishableFrame, 'pointName' | 'takenAt' | 'takerName'>): string {
  return `Foto del día · ${plain(frame.pointName)} · ${dayAndMonth(frame.takenAt, APP_TIME_ZONE)}\n${plain(frame.takerName)}`
}

export async function publishFrame(event: H3Event, frame: PublishableFrame): Promise<FramePublishOutcome> {
  if (frame.published) return FramePublishOutcome.ALREADY_PUBLISHED
  if (!frame.firstOfDay || frame.gaveUp) return FramePublishOutcome.NOT_COVERING
  if (!isDiscordConfigured(event) || frame.threadId === null) return FramePublishOutcome.NO_CHANNEL
  if (!(await claimPublication(event, frame.id))) return FramePublishOutcome.NOT_CLAIMED

  let posted = false
  try {
    const photo = await downloadPhoto(event, frame.storagePath)
    const sent = await postToThread(
      event,
      frame.threadId,
      frameMessage(frame),
      [{ filename: 'foto-del-dia.jpg', data: photo }],
      `photo-frame:${frame.id}`,
    )
    posted = true
    await markFramePublished(event, frame.id, sent.id)
    return FramePublishOutcome.PUBLISHED
  } catch (err) {
    // A post that failed gives its claim back, so the next try need not wait for it to go stale (the attempt stays
    // counted). One that DID go out but could not be marked keeps it: the next caller must not post it again.
    if (!posted) {
      await releasePublication(event, frame.id).catch((releaseError: unknown) => {
        logger.error('photos', releaseError)
      })
    }
    throw err
  }
}

/**
 * The frame, then the earlier ones of its obra that never went out — whether or not the frame's own post failed,
 * which is then the caller's to hear.
 */
export async function publishFrameAndCatchUp(event: H3Event, frame: PublishableFrame): Promise<void> {
  let failure: unknown = null
  let failed = false
  try {
    await publishFrame(event, frame)
  } catch (err) {
    failed = true
    failure = err
  }
  try {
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
  } catch (err) {
    logger.error('photos', err)
  }
  if (failed) throw failure
}
