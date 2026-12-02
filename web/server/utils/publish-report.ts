/**
 * Posts a report to Discord. Every report publishes: a project keeps one text
 * message per day (`formatDayMessage`), written again from all the day's
 * reports each time one arrives, and each report's photos and voice notes go
 * in messages of their own below it. Projects that share a terrain share the
 * day: a report goes, the same way, to the thread of every project of its
 * terrain that has one — each with its own message of the day and its own
 * copy of the files.
 *
 * Safe to call again at every step. Each message out is recorded before the
 * next is sent, and keyed (`messageNonce`) so a retry after a dropped
 * connection gets back the message Discord already has instead of a second
 * one. The day's message is keyed by its project and the day, whatever it
 * says: a retry of its post gets the first one back, as it is now, and edits
 * it. A file is recorded in each thread it goes out in (`recordMediaPosts`), so
 * a retry — however late, long after Discord stops matching a nonce — posts it
 * only in the threads it is missing from.
 *
 * Two residents of a terrain may publish at once. Both rewrite the whole day,
 * so neither may leave the other's report out of what a message ends up
 * saying: see `writeDayMessage`.
 *
 * The thread of the report's own project counts as it always did: if it
 * fails, the publish fails. Another project's thread the bot cannot post in at
 * all (Discord's 403 or 404) is left out and logged, and the report counts as
 * published once every thread it can reach has it; the next publish of the
 * terrain tries that thread again. Any other failure there fails the publish,
 * to be tried again. A project that leaves the terrain while the report goes
 * out is let go.
 */
import type { H3Event } from 'h3'
import type {
  ProjectDay,
  PublishableReport,
  SiteDayProject,
  StoredMedia,
} from '~~/server/utils/reports-repository'
import { APP_TIME_ZONE } from '~/config/app'
import { AppError, normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { formatDayMessage, plain, reportLabel } from '~/features/reports/discord-message'
import { MEDIA_KIND_LABELS } from '~/features/reports/labels'
import { timeOfDay } from '~/utils/date'
import { apiError } from '~~/server/utils/api-error'
import {
  deleteMessage,
  DiscordEdit,
  editMessage,
  isDiscordConfigured,
  MAX_FILES_PER_MESSAGE,
  postToThread,
  threadRefusal,
} from '~~/server/utils/discord'
import { createDownloader } from '~~/server/utils/report-media'
import { ensureExtracted } from '~~/server/utils/report-review'
import {
  downloadReportMedia,
  findDayReports,
  findPublishableReport,
  loadProjectDay,
  markMediaPublished,
  markReportPublished,
  recordDayMessage,
  recordMediaPosts,
  recordSiteDayMessage,
} from '~~/server/utils/reports-repository'

export enum PublishOutcome {
  PUBLISHED = 'published',
  ALREADY_PUBLISHED = 'already_published',
  /**
   * Saved, but there is nowhere to post it: no bot token, or no project of its
   * terrain has a thread yet. It stays on the board, and once one has a thread
   * the next report of that day carries it in the day's message.
   */
  NO_CHANNEL = 'no_channel',
}

/**
 * How many times one publish writes a thread's message of the day and reads
 * the day back. More than one is only needed while someone else publishes the
 * same day at the same moment. A day still changing after the last of them
 * fails the publish as "try again later": the phone keeps the report queued,
 * and its next attempt starts over.
 */
const MAX_DAY_WRITES = 3

/** What the phone is told when the post must be tried again: the report itself is saved. */
const NOT_POSTED_YET = 'El reporte se guardó, pero aún no se pudo publicar en Discord.'

/** A thread the report goes to: a project of its terrain that has one. */
type Target = SiteDayProject & { threadId: string }

function isOwn(report: PublishableReport, target: Target): boolean {
  return target.projectId === report.projectId
}

/** Whether `target` is still a project of the terrain, as `day` has it. */
function inTerrain(day: ProjectDay, target: Target): boolean {
  return day.site.some((project) => project.projectId === target.projectId)
}

/** What a failure in one thread does to the publish. */
enum ThreadFailure {
  /** The publish fails: the phone hears it and tries again. */
  FAILS = 'fails',
  /** That thread is left out of this publish; the others go on. */
  LEFT_OUT = 'left_out',
  /** The database will not take the report itself there: no other thread of the terrain is written. */
  REPORT_REFUSED = 'report_refused',
}

/** Logged when a thread is left out: which project and thread, and why — never what the report says. */
function logLeftOut(target: Target, verb: string, why: string): void {
  logger.error(
    'discord',
    new AppError(
      'FORBIDDEN',
      `${verb} el hilo de la obra ${target.code} (${target.threadId}): ${why}.`,
    ),
  )
}

function extensionOf(path: string): string {
  return path.slice(path.lastIndexOf('.') + 1)
}

/**
 * The threads of the report's terrain: its own project's first — where it is
 * filed — then the others, by code. Projects without a thread are left out.
 */
function targetsOf(day: ProjectDay, projectId: string): Target[] {
  const targets = day.site.flatMap((project) =>
    project.threadId === null ? [] : [{ ...project, threadId: project.threadId }],
  )
  return [
    ...targets.filter((target) => target.projectId === projectId),
    ...targets.filter((target) => target.projectId !== projectId),
  ]
}

/** What the day's message says in `target`'s thread, as `day` has the terrain's day. */
function textIn(day: ProjectDay, target: Target, now: Date): string {
  return formatDayMessage({
    ...day.day,
    projectCode: target.code,
    projectName: target.name,
    now,
  })
}

/** The message of the day recorded for `target`'s project; null when none is. */
function recordedIn(day: ProjectDay, target: Target): string | null {
  return day.site.find((project) => project.projectId === target.projectId)?.messageId ?? null
}

/**
 * Records the message of the day in `target`'s thread and returns the one that
 * stayed: for the report's own project, as it always was; for another project
 * of its terrain, through the function that checks it is one.
 */
function recordIn(
  event: H3Event,
  report: PublishableReport,
  target: Target,
  messageId: string,
  replace: boolean,
): Promise<string> {
  return isOwn(report, target)
    ? recordDayMessage(event, report.id, messageId, replace)
    : recordSiteDayMessage(event, report.id, target.projectId, messageId, replace)
}

/**
 * Writes the message of the day in `target`'s thread so that it says what the
 * day holds now, and returns its id with the last read of the day — or a null
 * id when a read finds the project no longer in the terrain: it is let go.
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
 * phone and will be written and checked again. Each thread of a terrain is
 * written and checked on its own, so this holds in every one of them.
 *
 * What the message says is known only after a write of this publish: a post
 * answered with another's message (same nonce) holds that one's text, and the
 * recorded message may be another resident's. So a message is written until
 * this publish has written it, or Discord has said it already says this.
 */
async function writeDayMessage(
  event: H3Event,
  report: PublishableReport,
  target: Target,
  start: ProjectDay,
  now: Date,
): Promise<{ messageId: string | null; day: ProjectDay }> {
  const key = `day:${target.projectId}:${report.reportDate}`
  let day = start
  let messageId = recordedIn(day, target)
  /** What the message says as far as this publish knows; null when it does not. */
  let shown: string | null = null
  /** The message is one this publish posted: the only kind it ever deletes. */
  let posted = false

  for (let write = 1; ; write++) {
    const text = textIn(day, target, now)

    if (messageId === null) {
      const first = await postToThread(event, target.threadId, text, [], key)
      messageId = await recordIn(event, report, target, first.id, false)
      posted = messageId === first.id
      // Another publish recorded its own first: only that one stays, with this text.
      if (posted) shown = first.content
      else await deleteMessage(event, target.threadId, first.id)
    }

    if (shown !== text) {
      if ((await editMessage(event, target.threadId, messageId, text)) === DiscordEdit.EDITED) {
        shown = text
      } else {
        // Deleted in Discord, or in an archived thread, which only a new message
        // brings back: a new one, keyed apart from the one before, which stays
        // in the thread (if it is still there) as it was.
        const fresh = await postToThread(event, target.threadId, text, [], `${key}:${messageId}`)
        messageId = await recordIn(event, report, target, fresh.id, true)
        shown = fresh.content
        posted = true
      }
    }

    day = await loadProjectDay(event, report.projectId, report.reportDate)
    if (!inTerrain(day, target)) return { messageId: null, day }
    const recorded = recordedIn(day, target)
    if (recorded !== null && recorded !== messageId) {
      // Another publish replaced it meanwhile: the one recorded is the day's message.
      // A message of this publish's goes; an older one stays, as history.
      if (posted) await deleteMessage(event, target.threadId, messageId)
      messageId = recorded
      shown = null
      posted = false
    }
    if (shown === textIn(day, target, now)) return { messageId, day }

    if (write === MAX_DAY_WRITES) {
      // Still changing after the last write: what landed may not hold it all.
      throw apiError('SERVER_ERROR', NOT_POSTED_YET)
    }
  }
}

/** Where each file has gone out, by file and then by project: the message that carried it. */
type Posts = Map<string, Map<string, string>>

/**
 * Marks published each file of `report` that every one of `owed` has, with
 * the message of the first, whichever attempt posted it — also one whose mark
 * failed before, or once the threads it is owed to are fewer. `marked` keeps
 * each from being marked twice in one publish.
 */
async function markPosted(
  event: H3Event,
  report: PublishableReport,
  owed: Target[],
  posts: Posts,
  marked: Set<string>,
): Promise<void> {
  const [first] = owed
  if (!first) return
  for (const media of report.media) {
    if (media.discordMessageId !== null || marked.has(media.id)) continue
    const carried = posts.get(media.id)
    const message = carried?.get(first.projectId)
    if (message === undefined || !owed.every((target) => carried?.has(target.projectId))) continue
    await markMediaPublished(event, media.id, message)
    marked.add(media.id)
  }
}

/**
 * The report's files still missing from `target`'s thread, ten to a message.
 * Each message is recorded as it goes, and each file marked published once
 * every thread it is owed to (`owed`, asked anew: it may lose one) has it.
 */
async function postFiles(
  event: H3Event,
  report: PublishableReport,
  target: Target,
  owed: () => Target[],
  posts: Posts,
  marked: Set<string>,
  download: (media: StoredMedia) => Promise<Blob>,
): Promise<void> {
  const label = reportLabel({ type: report.reportType, moment: report.moment })
  const content = `📎 ${label} · ${timeOfDay(report.capturedAt, APP_TIME_ZONE)} · ${plain(report.authorName)}`
  const numbered = report.media.map((media, index) => ({ media, index }))
  const postedIn = (media: StoredMedia) => posts.get(media.id) ?? new Map<string, string>()
  const pending = numbered.filter(
    ({ media }) => media.discordMessageId === null && !postedIn(media).has(target.projectId),
  )

  for (let from = 0; from < pending.length; from += MAX_FILES_PER_MESSAGE) {
    const batch = pending.slice(from, from + MAX_FILES_PER_MESSAGE)
    const ids = batch.map(({ media }) => media.id)
    const files = await Promise.all(
      batch.map(async ({ media, index }) => ({
        filename: `${MEDIA_KIND_LABELS[media.kind].toLowerCase().replaceAll(' ', '-')}-${index + 1}.${extensionOf(media.storagePath)}`,
        data: await download(media),
      })),
    )
    // Same files, same message: a retry gets back the one Discord already has.
    // In the report's own project the key is the one it always was.
    const key = JSON.stringify(
      isOwn(report, target)
        ? { reportId: report.id, files: ids }
        : { reportId: report.id, projectId: target.projectId, files: ids },
    )
    const sent = await postToThread(event, target.threadId, content, files, key)
    await recordMediaPosts(event, ids, target.projectId, sent.id)
    for (const { media } of batch)
      posts.set(media.id, postedIn(media).set(target.projectId, sent.id))
    await markPosted(event, report, owed(), posts, marked)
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

  if (!isDiscordConfigured(event)) return PublishOutcome.NO_CHANNEL
  let day = await loadProjectDay(event, report.projectId, report.reportDate)
  const targets = targetsOf(day, report.projectId)
  if (targets.length === 0) return PublishOutcome.NO_CHANNEL

  // Each thread on its own: one that fails does not keep the report from the
  // others. The first failure is what the phone hears, and it tries again.
  const now = new Date()
  const failures: unknown[] = []
  /** Projects the report is not owed to after all: a thread the bot cannot post in, one that left the terrain, one that refuses the report. */
  const leftOut = new Set<string>()
  const written: Array<{ target: Target; messageId: string }> = []

  /**
   * What a failure in `target`'s thread does. Its own project's keeps its
   * meaning: the publish fails — and a refusal of the report there is a refusal
   * everywhere. Another project's thread is left out when Discord says the bot
   * cannot post in it, or when the database will not record the report there:
   * because the project left the terrain (the day, read again, says so) or
   * because of the report itself — then the rest of the terrain would refuse it
   * too. Anything else fails the publish, to be tried again.
   */
  const settle = async (target: Target, err: unknown): Promise<ThreadFailure> => {
    const refused = normalizeError(err).code === 'FORBIDDEN'
    if (isOwn(report, target)) {
      failures.push(err)
      return refused ? ThreadFailure.REPORT_REFUSED : ThreadFailure.FAILS
    }
    const refusal = threadRefusal(err)
    if (refusal) {
      logLeftOut(target, 'Se salta', `Discord respondió ${refusal.status}, código ${refusal.code}`)
      leftOut.add(target.projectId)
      return ThreadFailure.LEFT_OUT
    }
    if (!refused) {
      failures.push(err)
      return ThreadFailure.FAILS
    }
    try {
      day = await loadProjectDay(event, report.projectId, report.reportDate)
    } catch (reread) {
      failures.push(reread)
      return ThreadFailure.FAILS
    }
    leftOut.add(target.projectId)
    if (!inTerrain(day, target)) return ThreadFailure.LEFT_OUT
    logLeftOut(target, 'Se deja fuera', 'la base no registra ahí este reporte')
    return ThreadFailure.REPORT_REFUSED
  }

  for (const target of targets) {
    if (!inTerrain(day, target)) {
      leftOut.add(target.projectId)
      continue
    }
    try {
      const result = await writeDayMessage(event, report, target, day, now)
      day = result.day
      if (result.messageId === null) leftOut.add(target.projectId)
      else written.push({ target, messageId: result.messageId })
    } catch (err) {
      if ((await settle(target, err)) === ThreadFailure.REPORT_REFUSED) {
        // Nothing more is posted where it would be refused too.
        for (const rest of targets) {
          if (!isOwn(report, rest) && !written.some((done) => done.target === rest))
            leftOut.add(rest.projectId)
        }
        break
      }
    }
  }
  /** The threads the report must be in to count as published, as the terrain is now. */
  const owed = () =>
    targets.filter((target) => !leftOut.has(target.projectId) && inTerrain(day, target))
  // Nowhere it could go: every thread of the terrain is out of the bot's reach.
  if (written.length === 0 && failures.length === 0) return PublishOutcome.NO_CHANNEL

  // The day's message carries every report of the day, so this one is in it —
  // and so are the author's earlier ones that day, which may never have gone
  // out (no thread then): those are marked and their files posted too. A report
  // counts as published once every thread it is owed to has it. Oldest first,
  // so each thread reads in order.
  const download = createDownloader({ download: (path) => downloadReportMedia(event, path) })
  const mine = (await findDayReports(event, report)).filter(
    (item) => item.capturedAt <= report.capturedAt,
  )
  const home = written.find(({ target }) => owed().includes(target))?.messageId ?? null
  if (failures.length === 0 && home !== null) {
    for (const item of mine) {
      if (item.discordMessageId === null) await markReportPublished(event, item.id, home)
    }
  }

  const posts: Posts = new Map(
    mine.flatMap((item) =>
      item.media.map((media): [string, Map<string, string>] => [
        media.id,
        new Map(media.posts.map((post) => [post.projectId, post.messageId])),
      ]),
    ),
  )
  const marked = new Set<string>()
  for (const { target } of written) {
    if (!owed().includes(target)) continue
    try {
      for (const item of mine) await postFiles(event, item, target, owed, posts, marked, download)
    } catch (err) {
      await settle(target, err)
    }
  }
  // Whatever attempt posted them, files every owed thread has are published.
  for (const item of mine) await markPosted(event, item, owed(), posts, marked)

  if (failures.length > 0) throw failures[0]
  return PublishOutcome.PUBLISHED
}
