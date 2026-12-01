/**
 * Posts a visit to Discord, in the thread of its farm: one message for the visit, written from the
 * last review that did not fail (`goodReview`) — or, when none did, from what was said and typed, as
 * the residents' reports are — and its files below it, ten to a message. It is the operational report
 * and nothing else: the message has no place for where anyone was or how the visit was recorded.
 *
 * It follows the residents' publisher (`publish-report.ts`) and shares its Discord client:
 *
 *  - Every message is keyed (`visit:<id>`, `visit-media:<ids>`: namespaced, so another kind of report
 *    can have its own) and posted with `postToThread`, so a retry within Discord's window gets back the
 *    message it already has instead of a second one.
 *  - Every message is recorded as it goes (`record_visit_post`, `record_visit_media_posts`), and the
 *    first one recorded stays: a visit posted twice learns which message is its own and deletes the
 *    other. A retry — however late, long after Discord stops matching a nonce — posts only what is
 *    not recorded.
 *  - WHO WRITES THAT. The author is proven first, with the technician's own token (`visit_for_publish`
 *    is the author's only). What the server derives — where a message went, and the review that
 *    precedes it — is written with the reminders robot's session: one sign-in for the whole request.
 *    The robot is signed in BEFORE anything is posted: a message that could not then be recorded
 *    would be posted again.
 *
 * What is never posted, and never refuses the visit: a photo whose bytes no longer match what the
 * server stored (`content_sha256`), or that does not come out of `stripPhotoMetadata` as it went in.
 * A technician may write his visit's folder in Storage directly, past the server's strip, so this
 * re-strip is the control: the photo is left out and logged (by id and size) for audit, and the rest
 * of the visit goes on.
 *
 * Never blocks: a Discord that fails, a thread that is gone, a file that cannot be read, Claude down
 * — the visit stays saved and is posted on the next try. A farm without a thread, or a thread the bot
 * can never post in (Discord says so with its own codes), is `NO_CHANNEL`: nothing is posted, and the
 * phone does not try again (the office sees the visit as not posted). A farm deactivated after the
 * visit still has its thread, and the visit goes there.
 */
import type { H3Event } from 'h3'
import type { VisitMessage } from '~/features/visits/discord-message'
import type { VisitForReview, VisitMediaItem } from '~/features/visits/types'
import type { Robot } from '~~/server/utils/robot-session'
import { createHash } from 'node:crypto'
import { AppError, normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { MEDIA_KIND_LABELS } from '~/features/reports/labels'
import { MediaKind } from '~/features/reports/types'
import { formatVisitFilesCaption, formatVisitMessage } from '~/features/visits/discord-message'
import { storedVisitExtraction } from '~/features/visits/extraction'
import { apiError } from '~~/server/utils/api-error'
import {
  deleteMessage,
  isDiscordConfigured,
  MAX_FILES_PER_MESSAGE,
  postToThread,
  threadRefusal,
} from '~~/server/utils/discord'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
import { createDownloader } from '~~/server/utils/report-media'
import { withRobot } from '~~/server/utils/robot-session'
import { ensureVisitReviewed } from '~~/server/utils/visit-review'
import {
  downloadVisitMedia,
  findVisitForReview,
  recordVisitMediaPosts,
  recordVisitPost,
  RobotRefusedError,
} from '~~/server/utils/visits-repository'

export enum VisitPublishOutcome {
  PUBLISHED = 'published',
  /** The visit's own message was already out: only files it was missing were posted, if any. */
  ALREADY_PUBLISHED = 'already_published',
  /** Saved, but there is nowhere to post it: no bot token, no thread, or one the bot can never post in. */
  NO_CHANNEL = 'no_channel',
}

/** What the phone is told when the post must be tried again: the visit itself is saved. */
const NOT_POSTED_YET = 'La visita se guardó, pero aún no se pudo publicar.'

/** The keys of the messages: same key, same message. Namespaced by what is posted. */
const visitKey = (visitId: string) => `visit:${visitId}`
const filesKey = (mediaIds: string[]) => `visit-media:${mediaIds.join(',')}`

/** Everything the visit's own message needs, from what the database holds of it. */
function messageOf(visit: VisitForReview, closing: NonNullable<VisitForReview['closing']>): VisitMessage {
  const notes = visit.media.filter((media) => media.kind === MediaKind.AUDIO)
  return {
    farmLabel: `${visit.farm.code} · ${visit.farm.name}`,
    technicianName: visit.visit.technicianName,
    openedAt: visit.visit.openedAt,
    closedAt: closing.closedAt,
    closeReason: closing.reason,
    // The last review that did not fail, never the last one at all.
    extraction: visit.goodReview?.extraction ? storedVisitExtraction(visit.goodReview.extraction) : null,
    transcripts: notes.flatMap((note) => (note.transcript ? [note.transcript] : [])),
    typedText: visit.text?.body ?? null,
    voiceNotes: notes.length,
    hasAnything: visit.text !== null || visit.media.length > 0,
  }
}

/** Everything is out: the message and every file. */
function isComplete(visit: VisitForReview): boolean {
  return visit.postedMessageId !== null && visit.media.every((media) => media.postedMessageId !== null)
}

function extensionOf(path: string): string {
  return path.slice(path.lastIndexOf('.') + 1)
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** What the file's photo or voice note is, and why it is not posted: for the log, by id and size only. */
function logLeftOut(visitId: string, media: VisitMediaItem, size: number, why: string): void {
  logger.error(
    'visits',
    new Error(`File of a visit left out of its post (visit ${visitId}, media ${media.id}, ${media.kind}, ${size} bytes): ${why}`),
  )
}

/**
 * The bytes to post for a file, or null when it must not go out. The file is read from Storage and
 * checked against what the server recorded: its SHA-256 must be the row's; a photo must also come out
 * of the strip exactly as it went in (and it is the stripped bytes that are posted). A technician who
 * wrote the file past the server fails one of the two. A file that is gone is left out as well; any
 * other failure to read it is thrown, to be tried again.
 */
async function verifiedBytes(
  visitId: string,
  media: VisitMediaItem,
  download: (media: VisitMediaItem) => Promise<Blob>,
): Promise<Uint8Array<ArrayBuffer> | null> {
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = new Uint8Array(await (await download(media)).arrayBuffer())
  } catch (err) {
    if (normalizeError(err).code !== 'NOT_FOUND') throw err
    logLeftOut(visitId, media, 0, 'the file is not in Storage')
    return null
  }

  if (sha256(bytes) !== media.contentSha256) {
    logLeftOut(visitId, media, bytes.length, 'its hash is not the one the server recorded')
    return null
  }
  if (media.kind !== MediaKind.PHOTO) return bytes

  const clean = stripPhotoMetadata(bytes)
  if (clean === null) {
    logLeftOut(visitId, media, bytes.length, 'it cannot be read as a photo')
    return null
  }
  if (!Buffer.from(clean).equals(bytes)) {
    logLeftOut(visitId, media, bytes.length, 'it still carries metadata')
    return null
  }
  return clean
}

/** Logged when Discord says the bot can never post in the farm's thread: which, and why — never what the visit says. */
function logUnreachable(visit: VisitForReview, threadId: string, why: string): void {
  logger.error(
    'discord',
    new AppError('FORBIDDEN', `Se salta el hilo de la granja ${visit.farm.code} (${threadId}): ${why}.`),
  )
}

/**
 * Posts a closed visit: its message, then the files it is missing. Safe to call again at every step.
 * The author only (the database says so with his token).
 */
export async function publishVisit(event: H3Event, visitId: string): Promise<VisitPublishOutcome> {
  const visit = await findVisitForReview(event, visitId)

  if (visit.closing === null) throw apiError('CONFLICT', 'Cierra la visita antes de publicarla.')
  if (isComplete(visit)) return VisitPublishOutcome.ALREADY_PUBLISHED

  try {
    return await withRobot(event, 'visit-publish', (robot) => publishWith(event, visitId, robot))
  } catch (err) {
    // The robot's session was refused (logged where it was raised): the server's setup, retryable.
    if (err instanceof RobotRefusedError) throw apiError('SERVER_ERROR', NOT_POSTED_YET)
    throw err
  }
}

async function publishWith(event: H3Event, visitId: string, robot: Robot): Promise<VisitPublishOutcome> {
  // Claude reads it now if no review has; if that fails, it goes out as said.
  await ensureVisitReviewed(event, visitId, robot)
  const visit = await findVisitForReview(event, visitId)
  const { closing } = visit
  if (closing === null) throw apiError('CONFLICT', 'Cierra la visita antes de publicarla.')

  const threadId = visit.farm.discordThreadId
  if (!isDiscordConfigured(event) || threadId === null) return VisitPublishOutcome.NO_CHANNEL

  /** The robot, signed in before anything is posted: what could not be recorded would be posted again. */
  const token = async (): Promise<string> => {
    const session = await robot.token()
    if (session === null) throw apiError('SERVER_ERROR', NOT_POSTED_YET)
    return session
  }

  const alreadyPosted = visit.postedMessageId !== null
  try {
    if (!alreadyPosted) {
      const session = await token()
      const sent = await postToThread(event, threadId, formatVisitMessage(messageOf(visit, closing)), [], visitKey(visitId))
      // The first one recorded stays: if it is not this one, this one is the stray.
      const stored = await recordVisitPost(event, session, visitId, sent.id)
      if (stored !== sent.id) await deleteMessage(event, threadId, sent.id)
    }
    await postFiles(event, visit, threadId, token)
  } catch (err) {
    const refusal = threadRefusal(err)
    if (refusal === null) throw err
    // Discord says the bot can never post there: nothing more to try, and the visit stays saved.
    logUnreachable(visit, threadId, `Discord respondió ${refusal.status}, código ${refusal.code}`)
    return VisitPublishOutcome.NO_CHANNEL
  }

  return alreadyPosted ? VisitPublishOutcome.ALREADY_PUBLISHED : VisitPublishOutcome.PUBLISHED
}

/**
 * The visit's files not yet out, ten to a message, each message recorded as it goes. A file that
 * cannot be verified is left out and logged, and the rest go; one that cannot be read right now is
 * tried again later: everything else is posted first, and then the first such failure is thrown.
 */
async function postFiles(
  event: H3Event,
  visit: VisitForReview,
  threadId: string,
  token: () => Promise<string>,
): Promise<void> {
  const visitId = visit.visit.id
  const pending = visit.media
    .map((media, index) => ({ media, index }))
    .filter(({ media }) => media.postedMessageId === null)
  if (pending.length === 0) return

  const download = createDownloader({ download: (path) => downloadVisitMedia(event, path) })
  const caption = formatVisitFilesCaption(visit.visit.openedAt, visit.visit.technicianName)
  let unreadable: unknown

  for (let from = 0; from < pending.length; from += MAX_FILES_PER_MESSAGE) {
    const slice = pending.slice(from, from + MAX_FILES_PER_MESSAGE)
    const checked = await Promise.all(
      slice.map(async ({ media, index }) => {
        try {
          const data = await verifiedBytes(visitId, media, download)
          if (data === null) return null
          const name = MEDIA_KIND_LABELS[media.kind].toLowerCase().replaceAll(' ', '-')
          return {
            id: media.id,
            file: { filename: `${name}-${index + 1}.${extensionOf(media.storagePath)}`, data: new Blob([data], { type: media.mime }) },
          }
        } catch (err) {
          unreadable ??= err
          return null
        }
      }),
    )
    const ready = checked.filter((item) => item !== null)
    if (ready.length === 0) continue

    const ids = ready.map((item) => item.id)
    const session = await token()
    // Same files, same message: a retry gets back the one Discord already has.
    const sent = await postToThread(event, threadId, caption, ready.map((item) => item.file), filesKey(ids))
    await recordVisitMediaPosts(event, session, ids, sent.id)
  }

  if (unreadable !== undefined) throw unreadable
}
