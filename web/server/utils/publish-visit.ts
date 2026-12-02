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
import type { DiscordFile, ThreadRefusal } from '~~/server/utils/discord'
import type { VisitMessage } from '~/features/visits/discord-message'
import type { VisitForReview, VisitMediaItem } from '~/features/visits/types'
import type { Robot } from '~~/server/utils/robot-session'
import { createHash } from 'node:crypto'
import { FetchError } from 'ofetch'
import { AppError, normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { MEDIA_KIND_LABELS } from '~/features/reports/labels'
import { MediaKind } from '~/features/reports/types'
import { formatVisitFilesCaption, formatVisitMessage } from '~/features/visits/discord-message'
import { storedVisitExtraction } from '~/features/visits/extraction'
import { hasAudioSignature, visitMediaExtension, visitMediaMime } from '~/features/visits/media'
import { apiError } from '~~/server/utils/api-error'
import {
  deleteMessage,
  isDiscordConfigured,
  MAX_FILES_PER_MESSAGE,
  postToThread,
  threadRefusal,
} from '~~/server/utils/discord'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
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

/** The most files of one visit that are ever posted; the rest are left out and logged. */
const MAX_FILES_PER_VISIT_POST = 40
/** The most bytes a message of files carries: well inside what Discord takes, whatever the count. */
const MAX_BYTES_PER_MESSAGE = 8 * 1024 * 1024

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
    // The author's publish posts the files right below it.
    filesPending: false,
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

/** What a file is posted as, by the server's own table: never by what its row says it is. */
interface FileToPost {
  bytes: Uint8Array<ArrayBuffer>
  extension: string
  mime: string
}

/**
 * The file to post, or null when it must not go out. First what it says it is: the kind, the type
 * and the extension of its path must agree by the server's own table (a photo is a JPEG), or a photo
 * could be recorded as a voice note and walk past the clean-up. Then the bytes, read from Storage:
 * their SHA-256 must be the row's; a photo must come out of the strip exactly as it went in (and
 * it is the stripped bytes that are posted); a voice note must carry the signature of its container. A technician
 * who wrote a file past the server fails one of these. A file that is gone is left out as well; any
 * other failure to read it is thrown, to be tried again.
 */
async function verifiedFile(
  visitId: string,
  media: VisitMediaItem,
  download: (path: string) => Promise<Blob>,
): Promise<FileToPost | null> {
  const isPhoto = media.kind === MediaKind.PHOTO
  const extension = extensionOf(media.storagePath)
  const mime = visitMediaMime(media.kind, extension)
  if (mime === null || visitMediaExtension(media.kind, media.mime) !== extension) {
    logLeftOut(visitId, media, media.byteSize, 'its kind, type and extension do not agree')
    return null
  }

  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = new Uint8Array(await (await download(media.storagePath)).arrayBuffer())
  } catch (err) {
    if (normalizeError(err).code !== 'NOT_FOUND') throw err
    logLeftOut(visitId, media, 0, 'the file is not in Storage')
    return null
  }

  if (sha256(bytes) !== media.contentSha256) {
    logLeftOut(visitId, media, bytes.length, 'its hash is not the one the server recorded')
    return null
  }
  if (!isPhoto) {
    // A voice note must carry its container's signature: a photo of any format (its GPS with it)
    // named .m4a is not audio, and is not posted as one.
    if (!hasAudioSignature(extension, bytes)) {
      logLeftOut(visitId, media, bytes.length, 'it is declared as a voice note but its bytes are not audio')
      return null
    }
    return { bytes, extension, mime }
  }
  const clean = stripPhotoMetadata(bytes)
  if (clean === null) {
    logLeftOut(visitId, media, bytes.length, 'it cannot be read as a photo')
    return null
  }
  if (!Buffer.from(clean).equals(bytes)) {
    logLeftOut(visitId, media, bytes.length, 'it still carries metadata')
    return null
  }
  return { bytes: clean, extension, mime }
}

/** Discord answering that the files of a post are too large: final for that batch. */
function isTooLarge(err: unknown): boolean {
  const cause = err instanceof Error ? err.cause : undefined
  return cause instanceof FetchError && cause.response?.status === 413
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
  const visit = await findVisitForReview(event, visitId).catch((err: unknown) => {
    // The database's refusal is worded for the review: this is about publishing.
    if (normalizeError(err).code === 'FORBIDDEN') throw apiError('FORBIDDEN', 'Solo quien abrió la visita puede publicarla.')
    throw err
  })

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

  /**
   * The robot, signed in and proven BEFORE anything is posted: a robot that signs in but whose
   * writes are refused would post on every retry, past Discord's window, and record nothing. An
   * empty list of files is the probe: the database checks the session is the robot's first and
   * records nothing. A refusal is a `RobotRefusedError` (logged where it is raised): nothing is posted.
   */
  let proven: Promise<string> | undefined
  const token = (): Promise<string> =>
    (proven ??= (async () => {
      const session = await robot.token()
      if (session === null) throw apiError('SERVER_ERROR', NOT_POSTED_YET)
      await recordVisitMediaPosts(event, session, [], '0')
      return session
    })())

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
    // Discord says the bot can never post there: nothing more to try, and the visit stays saved. (A
    // resident's report FAILS its publish when its own thread refuses, and the phone tries again; a
    // visit answers no_channel instead, so that a thread nobody can fix never keeps the phone retrying.)
    logUnreachable(visit, threadId, `Discord respondió ${refusal.status}, código ${refusal.code}`)
    return VisitPublishOutcome.NO_CHANNEL
  }

  return alreadyPosted ? VisitPublishOutcome.ALREADY_PUBLISHED : VisitPublishOutcome.PUBLISHED
}

/**
 * As the robot, with no technician: the text of a closed visit nobody published (`visits_to_publish`, the
 * daily sweep), from its last review that did not fail or from what was said, exactly as its author's publish
 * would write it, with the same key (`visit:<id>`: a publish of his at the same moment gets the same message)
 * and recorded the same way (the first stays; a stray is deleted). NEVER ITS FILES: the robot cannot read the
 * bucket, so a visit with files ends «(archivos pendientes)», and the technician's own next publish posts them
 * below it (`ALREADY_PUBLISHED` plus the files missing). A thread the bot can never post in is `NO_CHANNEL`, with
 * what Discord said (`refusal`), so that the sweep records it and stops offering that farm for a while.
 */
export async function publishVisitText(
  event: H3Event,
  robotToken: string,
  visit: VisitForReview,
): Promise<{ outcome: VisitPublishOutcome; refusal: ThreadRefusal | null }> {
  const { closing } = visit
  const threadId = visit.farm.discordThreadId
  if (closing === null || threadId === null || !isDiscordConfigured(event)) {
    return { outcome: VisitPublishOutcome.NO_CHANNEL, refusal: null }
  }
  if (visit.postedMessageId !== null) return { outcome: VisitPublishOutcome.ALREADY_PUBLISHED, refusal: null }

  const visitId = visit.visit.id
  try {
    const message = { ...messageOf(visit, closing), filesPending: visit.media.length > 0 }
    const sent = await postToThread(event, threadId, formatVisitMessage(message), [], visitKey(visitId))
    const stored = await recordVisitPost(event, robotToken, visitId, sent.id)
    if (stored === sent.id) return { outcome: VisitPublishOutcome.PUBLISHED, refusal: null }
    await deleteMessage(event, threadId, sent.id)
    return { outcome: VisitPublishOutcome.ALREADY_PUBLISHED, refusal: null }
  } catch (err) {
    const refusal = threadRefusal(err)
    if (refusal === null) throw err
    logUnreachable(visit, threadId, `Discord respondió ${refusal.status}, código ${refusal.code}`)
    // What Discord said goes back with it: the sweep records the thread as unreachable, and pages on.
    return { outcome: VisitPublishOutcome.NO_CHANNEL, refusal }
  }
}

/**
 * The visit's files not yet out, in messages of at most ten files and `MAX_BYTES_PER_MESSAGE`, each
 * recorded as it goes. Each file is read when its turn comes and let go once its message is posted,
 * so a long visit never holds all of its files at once. A file that cannot be verified is left out
 * and logged, and the rest go; one that cannot be read right now is tried again later: everything
 * else is posted first, and then the first such failure is thrown. A batch Discord says is too large
 * is left out and logged: it is not tried again. Files beyond `MAX_FILES_PER_VISIT_POST` are never posted.
 */
async function postFiles(
  event: H3Event,
  visit: VisitForReview,
  threadId: string,
  token: () => Promise<string>,
): Promise<void> {
  const visitId = visit.visit.id
  const numbered = visit.media.map((media, index) => ({ media, index }))
  // The first files are those the SERVER received first (then by id), never by the time the phone
  // claims: a phone cannot put its files ahead of the others. They are still posted in the order taken.
  const received = [...visit.media].sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt) || a.id.localeCompare(b.id))
  const kept = new Set(received.slice(0, MAX_FILES_PER_VISIT_POST).map((media) => media.id))
  const beyond = numbered.filter(({ media }) => !kept.has(media.id) && media.postedMessageId === null).length
  if (beyond > 0) {
    logger.error('visits', new Error(`Files of a visit left out of its post (visit ${visitId}): ${beyond} beyond the first ${MAX_FILES_PER_VISIT_POST}`))
  }
  const pending = numbered.filter(({ media }) => kept.has(media.id) && media.postedMessageId === null)
  if (pending.length === 0) return

  const caption = formatVisitFilesCaption(visit.visit.openedAt, visit.visit.technicianName)
  const download = (path: string) => downloadVisitMedia(event, path)
  let unreadable: unknown
  let batch: Array<{ id: string; file: DiscordFile }> = []
  let batchBytes = 0

  const flush = async (): Promise<void> => {
    const ready = batch
    batch = []
    batchBytes = 0
    if (ready.length === 0) return
    const ids = ready.map((item) => item.id)
    const session = await token()
    try {
      // Same files, same message: a retry gets back the one Discord already has.
      const sent = await postToThread(event, threadId, caption, ready.map((item) => item.file), filesKey(ids))
      await recordVisitMediaPosts(event, session, ids, sent.id)
    } catch (err) {
      if (!isTooLarge(err)) throw err
      logger.error('visits', new Error(`Files of a visit left out of its post (visit ${visitId}): Discord refused ${ids.length} files as too large`))
    }
  }

  for (const { media, index } of pending) {
    let posted: FileToPost | null
    try {
      posted = await verifiedFile(visitId, media, download)
    } catch (err) {
      unreadable ??= err
      continue
    }
    if (posted === null) continue
    if (posted.bytes.length > MAX_BYTES_PER_MESSAGE) {
      logLeftOut(visitId, media, posted.bytes.length, 'it is larger than a message of files may carry')
      continue
    }
    if (batch.length >= MAX_FILES_PER_MESSAGE || batchBytes + posted.bytes.length > MAX_BYTES_PER_MESSAGE) await flush()
    const name = MEDIA_KIND_LABELS[media.kind].toLowerCase().replaceAll(' ', '-')
    batch.push({
      id: media.id,
      file: { filename: `${name}-${index + 1}.${posted.extension}`, data: new Blob([posted.bytes], { type: posted.mime }) },
    })
    batchBytes += posted.bytes.length
  }
  await flush()

  if (unreadable !== undefined) throw unreadable
}
