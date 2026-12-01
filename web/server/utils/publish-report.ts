/**
 * Posts a report to its project's Discord thread. Every report publishes: the
 * project keeps one text message per day (`formatDayMessage`), written again
 * from all the day's reports each time one arrives, and each report's photos
 * and voice notes go in messages of their own below it.
 *
 * Safe to call again at every step. Each message out is recorded before the
 * next is sent, and keyed (`messageNonce`) so a retry after a dropped
 * connection gets back the message Discord already has instead of a second
 * one. The day's message is keyed by the project and the day, whatever it
 * says: a retry of its post gets the first one back, as it is now, and edits it.
 *
 * Two residents of a project may publish at once. Both rewrite the whole day,
 * so neither may leave the other's report out of what the message ends up
 * saying: see `writeDayMessage`.
 */
import type { H3Event } from 'h3'
import type { PublishableReport, StoredMedia } from '~~/server/utils/reports-repository'
import { APP_TIME_ZONE } from '~/config/app'
import { formatDayMessage, plain } from '~/features/reports/discord-message'
import { MEDIA_KIND_LABELS, REPORT_MOMENT_LABELS } from '~/features/reports/labels'
import { timeOfDay } from '~/utils/date'
import { apiError } from '~~/server/utils/api-error'
import {
  deleteMessage,
  DiscordEdit,
  editMessage,
  isDiscordConfigured,
  MAX_FILES_PER_MESSAGE,
  postToThread,
} from '~~/server/utils/discord'
import { createDownloader } from '~~/server/utils/report-media'
import { ensureExtracted } from '~~/server/utils/report-review'
import {
  findDayReports,
  findPublishableReport,
  loadProjectDay,
  markMediaPublished,
  markReportPublished,
  recordDayMessage,
} from '~~/server/utils/reports-repository'

export enum PublishOutcome {
  PUBLISHED = 'published',
  ALREADY_PUBLISHED = 'already_published',
  /**
   * Saved, but there is nowhere to post it: no bot token, or the project has no
   * thread yet. It stays on the board, and once the project has a thread the
   * next report of that day carries it in the day's message.
   */
  NO_CHANNEL = 'no_channel',
}

/**
 * How many times one publish writes the day's message and reads the day back.
 * More than one is only needed while someone else publishes the same day at
 * the same moment. A day still changing after the last of them fails the
 * publish as "try again later": the phone keeps the report queued, and its next
 * attempt starts over.
 */
const MAX_DAY_WRITES = 3

function extensionOf(path: string): string {
  return path.slice(path.lastIndexOf('.') + 1)
}

/**
 * Writes the project's message of the day so that it says what the day holds
 * now, and returns its id.
 *
 * The danger is two publishes of the same day at once: each reads the day and
 * rewrites the whole message, so the write that lands last wins, and it may
 * come from a read taken before the other report was even saved. Discord gives
 * no way to write only if the message is as read. So after every write, this
 * one included, each publish reads the day again: if the day says something
 * else by now it writes again, and after the last write allowed it fails
 * instead of counting as published. A publish succeeds only when a read taken
 * after its last write found nothing new. So the write that lands last either
 * belongs to a publish that succeeded — then every report saved before its
 * read is in it, and any report saved after that read is published, and so
 * written, later — or to one that failed, whose report is still queued on its
 * phone and will be written and checked again.
 *
 * What the message says is known only after a write of this publish: a post
 * answered with another's message (same nonce) holds that one's text, and the
 * recorded message may be another resident's. So a message is written until
 * this publish has written it, or Discord has said it already says this.
 */
async function writeDayMessage(
  event: H3Event,
  report: PublishableReport,
  threadId: string,
  now: Date,
): Promise<string> {
  const key = `day:${report.projectId}:${report.reportDate}`
  let state = await loadProjectDay(event, report.projectId, report.reportDate)
  let messageId = state.messageId
  /** What the message says as far as this publish knows; null when it does not. */
  let shown: string | null = null
  /** The message is one this publish posted: the only kind it ever deletes. */
  let posted = false

  for (let write = 1; ; write++) {
    const text = formatDayMessage({ ...state.day, now })

    if (messageId === null) {
      const first = await postToThread(event, threadId, text, [], key)
      messageId = await recordDayMessage(event, report.id, first.id, false)
      posted = messageId === first.id
      // Another publish recorded its own first: only that one stays, with this text.
      if (posted) shown = first.content
      else await deleteMessage(event, threadId, first.id)
    }

    if (shown !== text) {
      if ((await editMessage(event, threadId, messageId, text)) === DiscordEdit.EDITED) {
        shown = text
      } else {
        // Deleted in Discord, or in an archived thread, which only a new message
        // brings back: a new one, keyed apart from the one before, which stays
        // in the thread (if it is still there) as it was.
        const fresh = await postToThread(event, threadId, text, [], `${key}:${messageId}`)
        messageId = await recordDayMessage(event, report.id, fresh.id, true)
        shown = fresh.content
        posted = true
      }
    }

    state = await loadProjectDay(event, report.projectId, report.reportDate)
    if (state.messageId !== null && state.messageId !== messageId) {
      // Another publish replaced it meanwhile: the one recorded is the day's message.
      // A message of this publish's goes; an older one stays, as history.
      if (posted) await deleteMessage(event, threadId, messageId)
      messageId = state.messageId
      shown = null
      posted = false
    }
    if (shown === formatDayMessage({ ...state.day, now })) return messageId

    if (write === MAX_DAY_WRITES) {
      // Still changing after the last write: what landed may not hold it all.
      throw apiError(
        'SERVER_ERROR',
        'El reporte se guardó, pero aún no se pudo publicar en Discord.',
      )
    }
  }
}

/** The report's files still to post, ten to a message, each marked as it goes. */
async function postFiles(
  event: H3Event,
  report: PublishableReport,
  threadId: string,
  download: (media: StoredMedia) => Promise<Blob>,
): Promise<void> {
  const content = `📎 ${REPORT_MOMENT_LABELS[report.moment]} · ${timeOfDay(report.capturedAt, APP_TIME_ZONE)} · ${plain(report.authorName)}`
  const numbered = report.media.map((media, index) => ({ media, index }))
  const pending = numbered.filter(({ media }) => media.discordMessageId === null)

  for (let from = 0; from < pending.length; from += MAX_FILES_PER_MESSAGE) {
    const batch = pending.slice(from, from + MAX_FILES_PER_MESSAGE)
    const files = await Promise.all(
      batch.map(async ({ media, index }) => ({
        filename: `${MEDIA_KIND_LABELS[media.kind].toLowerCase().replaceAll(' ', '-')}-${index + 1}.${extensionOf(media.storagePath)}`,
        data: await download(media),
      })),
    )
    // Same files, same message: a retry gets back the one Discord already has.
    const key = JSON.stringify({ reportId: report.id, files: batch.map(({ media }) => media.id) })
    const posted = await postToThread(event, threadId, content, files, key)
    for (const { media } of batch) await markMediaPublished(event, media.id, posted.id)
  }
}

export async function publishReport(
  event: H3Event,
  reportId: string,
  userId: string,
): Promise<PublishOutcome> {
  const report = await findPublishableReport(event, reportId)

  if (!report) throw apiError('NOT_FOUND', 'El reporte aún no está guardado.')
  if (report.authorId !== userId) {
    throw apiError('FORBIDDEN', 'Solo quien escribió el reporte puede publicarlo.')
  }
  if (report.discordMessageId !== null && report.media.every((m) => m.discordMessageId !== null)) {
    return PublishOutcome.ALREADY_PUBLISHED
  }

  // Claude reads it now if no review has; if that fails, it goes out as said.
  await ensureExtracted(event, [report], userId)

  if (!report.discordThreadId || !isDiscordConfigured(event)) return PublishOutcome.NO_CHANNEL
  const threadId = report.discordThreadId

  const messageId = await writeDayMessage(event, report, threadId, new Date())

  // The day's message carries every report of the day, so this one is in it —
  // and so are the author's earlier ones that day, which may never have gone
  // out (the project had no thread then): those are marked and their files
  // posted too. Oldest first, so the thread reads in order.
  const download = createDownloader(event)
  const mine = (await findDayReports(event, report)).filter(
    (item) => item.capturedAt <= report.capturedAt,
  )
  for (const item of mine) {
    if (item.discordMessageId === null) await markReportPublished(event, item.id, messageId)
    await postFiles(event, item, threadId, download)
  }

  return PublishOutcome.PUBLISHED
}
