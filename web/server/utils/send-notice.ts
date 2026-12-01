/**
 * Sends a notice or an office report: stores its audio and settles its text,
 * saves it with its recipients, rings each of their phones that has
 * notifications on, and posts it to the Discord thread of every chosen project
 * that has one.
 *
 * Once saved, the notice exists: it waits for every recipient in the app
 * whatever happens next, so nothing that goes wrong with the phones or with
 * Discord fails the request. What did not reach a thread is counted, and
 * `publishNotice` («Reintentar») posts it where it is still missing. An audio
 * that could not be stored fails the request before anything is saved, so
 * nothing goes out half: the office sends it again.
 *
 * The same id again — a double tap, a retry after a lost answer — saves
 * nothing, rings nobody, and posts only where the notice is missing. Each post
 * is keyed by notice and project (`messageNonce`), so a retry right after one
 * that did go through gets Discord's message back instead of a second one.
 */
import type { H3Event } from 'h3'
import type { NewNotice } from '~/features/notices/schemas'
import type {
  NoticeDelivery,
  NoticeDiscordMessage,
  NoticePublication,
} from '~/features/notices/types'
import type { DiscordFile } from '~~/server/utils/discord'
import type {
  CreatedNotice,
  NoticeProjectPost,
  NoticeToPublish,
} from '~~/server/utils/notices-repository'
import { logger } from '~/core/logger'
import {
  discordPublication,
  noticeDiscordMessage,
  noticeMessage,
  OFFICE_REPORT_MAX_LENGTH,
} from '~/features/notices/notices'
import { NoticeKind } from '~/features/notices/types'
import { PushMessageSchema } from '~/features/reports/schemas'
import { apiError } from '~~/server/utils/api-error'
import { isDiscordConfigured, postToThread } from '~~/server/utils/discord'
import {
  createNotice,
  downloadNoticeAudio,
  findNoticeToPublish,
  markNoticePosted,
  noticePushTargets,
  uploadNoticeAudio,
} from '~~/server/utils/notices-repository'
import { forgetPushSubscription } from '~~/server/utils/reports-repository'
import { transcribe } from '~~/server/utils/transcription'
import { isPushConfigured, PushResult, sendPush } from '~~/server/utils/web-push'

/** What an office report says when nothing in its audio could be made out: the audio goes attached. */
const AUDIO_ONLY_BODY = 'Reporte de oficina en audio.'

/** The name its files take in Discord. */
const FILE_NAMES: Record<NoticeKind, string> = {
  [NoticeKind.NOTICE]: 'aviso',
  [NoticeKind.OFFICE_REPORT]: 'reporte-de-oficina',
}

/**
 * Threads posted to at once. Each thread has its own rate limit, so this only
 * keeps a Discord that does not answer from holding the request for one
 * timeout per project, one after another.
 */
const MAX_PARALLEL_POSTS = 4

/** An office report's audio, as received and checked: a voice note's types and size. */
export interface NoticeAudio {
  data: Blob
  mime: string
  extension: string
}

/** A project of the notice whose thread can still get it. */
type PostableProject = NoticeProjectPost & { threadId: string }

export async function sendNotice(
  event: H3Event,
  notice: NewNotice,
  audio: NoticeAudio | null,
): Promise<NoticeDelivery> {
  const audioPath = audio ? `${notice.id}.${audio.extension}` : null
  // Before anything is saved: a report must never point at an audio that is not there.
  if (audio && audioPath) await uploadNoticeAudio(event, audioPath, audio.data, audio.mime)

  const body =
    audio && audioPath && notice.body === ''
      ? await spokenText(event, audio, audioPath)
      : notice.body

  const created = await createNotice(event, {
    id: notice.id,
    kind: notice.kind,
    body,
    projectIds: notice.projectIds,
    audioPath,
  })
  const pushed = created.created ? await pushNotice(event, created, notice.kind, body) : 0
  const publication = await publishSaved(event, created.id, notice.projectIds, audio?.data ?? null)

  return { id: created.id, recipients: created.recipients, pushed, ...publication }
}

/** «Reintentar»: posts a saved notice to the threads that do not have it yet. Its sender only. */
export async function publishNotice(
  event: H3Event,
  noticeId: string,
  userId: string,
): Promise<NoticePublication> {
  const notice = await findNoticeToPublish(event, noticeId)

  if (!notice) throw apiError('NOT_FOUND', 'Ese aviso no existe.')
  if (notice.authorId !== userId) {
    throw apiError('FORBIDDEN', 'Solo quien envió el aviso puede publicarlo.')
  }

  return publish(event, notice, null)
}

/** What the audio says, cut to what a report holds; a fixed line when nothing could be made out. */
async function spokenText(event: H3Event, audio: NoticeAudio, path: string): Promise<string> {
  const heard = (await transcribe(event, audio.data, path))?.trim()
  if (!heard) return AUDIO_ONLY_BODY

  const characters = Array.from(heard)
  return characters.length <= OFFICE_REPORT_MAX_LENGTH
    ? heard
    : `${characters.slice(0, OFFICE_REPORT_MAX_LENGTH - 1).join('')}…`
}

/** How many phones the notification reached. Never throws: every failure is logged and counted out. */
async function pushNotice(
  event: H3Event,
  notice: CreatedNotice,
  kind: NoticeKind,
  body: string,
): Promise<number> {
  if (!isPushConfigured(event)) return 0

  try {
    // Checked against the schema the service worker reads it with.
    const message = PushMessageSchema.parse(noticeMessage(notice.id, kind, notice.authorName, body))
    const targets = await noticePushTargets(event, notice.id)
    const pushes = await Promise.all(
      targets.map(async (target) => ({ target, result: await sendPush(event, target, message) })),
    )

    for (const { target, result } of pushes) {
      if (result !== PushResult.GONE) continue
      try {
        await forgetPushSubscription(event, target.endpoint)
      } catch (err) {
        logger.error('notices', err)
      }
    }

    return pushes.filter(({ result }) => result === PushResult.SENT).length
  } catch (err) {
    logger.error('notices', err)
    return 0
  }
}

/**
 * Posts a notice just saved. Never throws: when even reading it back fails,
 * nothing went out, and every chosen project is left for «Reintentar».
 */
async function publishSaved(
  event: H3Event,
  noticeId: string,
  projectIds: string[] | null,
  audio: Blob | null,
): Promise<NoticePublication> {
  const unknown = { posted: 0, projects: new Set(projectIds ?? []).size, threadless: 0 }
  try {
    const notice = await findNoticeToPublish(event, noticeId)
    return notice ? await publish(event, notice, audio) : unknown
  } catch (err) {
    logger.error('notices', err)
    return unknown
  }
}

/**
 * Posts the notice to each chosen project's thread that does not have it, and
 * records each post. A project without a thread is counted apart — it waits for
 * one, and is posted to on a «Reintentar» once it has it; a post that failed is
 * counted as missing. Neither is thrown. `audio` is the one in hand; otherwise
 * it is read back from storage, once.
 */
async function publish(
  event: H3Event,
  notice: NoticeToPublish,
  audio: Blob | null,
): Promise<NoticePublication> {
  const postable = notice.projects.filter(
    (project): project is PostableProject =>
      project.discordMessageId === null && project.threadId !== null,
  )
  if (postable.length === 0 || !isDiscordConfigured(event)) {
    return discordPublication(notice.projects)
  }

  const message = noticeDiscordMessage(notice)
  let files: Promise<DiscordFile[]> | undefined
  const filesOnce = () => (files ??= discordFiles(event, notice, message, audio))

  /** What went out now, by project: recorded, so counted as on Discord. */
  const posts = new Map<string, string>()
  let next = 0
  const postNext = async (): Promise<void> => {
    while (next < postable.length) {
      const project = postable[next++]
      if (!project) continue
      try {
        const sent = await postToThread(
          event,
          project.threadId,
          message.content,
          await filesOnce(),
          `notice:${notice.id}:${project.projectId}`,
        )
        await markNoticePosted(event, notice.id, project.projectId, sent.id)
        posts.set(project.projectId, sent.id)
      } catch (err) {
        logger.error('notices', err)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_POSTS, postable.length) }, postNext))

  return discordPublication(
    notice.projects.map((project) => ({
      threadId: project.threadId,
      discordMessageId: project.discordMessageId ?? posts.get(project.projectId) ?? null,
    })),
  )
}

/** The audio, and the whole text when the message had to be cut. */
async function discordFiles(
  event: H3Event,
  notice: NoticeToPublish,
  message: NoticeDiscordMessage,
  audio: Blob | null,
): Promise<DiscordFile[]> {
  const name = FILE_NAMES[notice.kind]
  const files: DiscordFile[] = []
  if (notice.audioPath) {
    files.push({
      filename: `${name}.${notice.audioPath.slice(notice.audioPath.lastIndexOf('.') + 1)}`,
      data: audio ?? (await downloadNoticeAudio(event, notice.audioPath)),
    })
  }
  if (message.fullText !== null) {
    files.push({
      filename: `${name}.txt`,
      data: new Blob([message.fullText], { type: 'text/plain;charset=utf-8' }),
    })
  }
  return files
}
