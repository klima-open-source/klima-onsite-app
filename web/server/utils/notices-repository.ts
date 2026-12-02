/**
 * Where notices are kept: every read and write of notice data, and the only
 * file that knows their tables, columns, functions and the bucket of their
 * audio.
 *
 * Every call carries the caller's own session. The database decides who may
 * send, read and confirm what, and Storage who hears an audio; nothing here
 * filters on its own authority. Notice texts and push endpoints travel only in
 * request bodies, never in a URL that ends up in a log.
 */
import type { H3Event } from 'h3'
import type {
  NoticeAudience,
  NoticeThreadPost,
  ResidentNotice,
  SentNotice,
} from '~/features/notices/types'
import type { PushTarget } from '~/features/reports/schemas'
import { z } from 'zod'
import { discordPublication, missingOnDiscord } from '~/features/notices/notices'
import { NoticeKind } from '~/features/notices/types'
import { apiError } from '~~/server/utils/api-error'
import { logIfCapped } from '~~/server/utils/capacity'
import { isStorageDuplicate, SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

const NOTICE_MEDIA_BUCKET = 'notice-media'

enum Table {
  NOTICES = '/notices',
}

enum Rpc {
  POST_NOTICE = '/rpc/post_notice',
  MARK_NOTICE_POSTED = '/rpc/mark_notice_posted',
  ACKNOWLEDGE_NOTICE = '/rpc/acknowledge_notice',
  NOTICE_PUSH_TARGETS = '/rpc/notice_push_targets',
  NOTICE_STATUS = '/rpc/notice_status',
  NOTICE_UNREAD = '/rpc/notice_unread',
  NOTICE_AUDIENCE = '/rpc/notice_audience',
}

/** A resident gets a handful a week; a guard, not a page size. */
const MAX_RESIDENT_NOTICES = 100
/** The office sees the most recent ones. */
const MAX_SENT_NOTICES = 50
/** A few dozen residents per notice, a phone or two each. */
const MAX_PUSH_TARGETS = 2_000
const MAX_UNREAD = 2_000
/** Every active project, a few hundred at most. */
const MAX_AUDIENCE = 500

// ─── Sending ─────────────────────────────────────────────────────────────────

/** A notice as it is saved: what the form sent, with the text and the audio the server settled. */
interface NoticeToSave {
  id: string
  kind: NoticeKind
  body: string
  /** Null is «Todos». */
  projectIds: string[] | null
  /** `<id>.<ext>` in the notices' bucket, already stored; null without audio. */
  audioPath: string | null
}

const SentRowSchema = z.object({
  notice_id: z.string(),
  author_name: z.string(),
  recipients: z.number(),
  created: z.boolean(),
})

/** A notice just saved: its id, the name it is signed with and how many it went to. */
export interface CreatedNotice {
  id: string
  authorName: string
  recipients: number
  /** False when this id had been saved already: nothing was saved now. */
  created: boolean
}

/**
 * Saves the notice and fixes its recipients, in one transaction; the same id
 * again saves nothing and answers with what was saved. Who sends it and the
 * name it is signed with come from the session.
 */
export async function createNotice(event: H3Event, notice: NoticeToSave): Promise<CreatedNotice> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.POST_NOTICE, {
    method: 'POST',
    body: {
      p_id: notice.id,
      p_kind: notice.kind,
      p_body: notice.body,
      p_project_ids: notice.projectIds,
      p_audio_path: notice.audioPath,
    },
  })
  const [row] = z.tuple([SentRowSchema]).parse(rows)
  return {
    id: row.notice_id,
    authorName: row.author_name,
    recipients: row.recipients,
    created: row.created,
  }
}

/**
 * Stores an office report's audio, before the report is saved. Storage's
 * policies decide who may; the retry of an upload that did finish finds the
 * file in place, which is success — files are never overwritten.
 */
export async function uploadNoticeAudio(
  event: H3Event,
  path: string,
  audio: Blob,
  mime: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.STORAGE, `/object/${NOTICE_MEDIA_BUCKET}/${path}`, {
    method: 'POST',
    body: audio,
    headers: { 'Content-Type': mime },
    tolerate: isStorageDuplicate,
  })
}

/** A notice's audio, read with the caller's session: Storage hands it only to whom it is for. */
export async function downloadNoticeAudio(event: H3Event, path: string): Promise<Blob> {
  const file = await supabaseRequest(
    event,
    SupabaseApi.STORAGE,
    `/object/authenticated/${NOTICE_MEDIA_BUCKET}/${path}`,
    { responseType: 'blob' },
  )

  if (!(file instanceof Blob)) throw apiError('SERVER_ERROR', 'No pudimos leer el audio.')
  return file
}

const PushTargetRowSchema = z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string() })

/** Every phone of the notice's recipients. Only its sender gets an answer. */
export async function noticePushTargets(event: H3Event, noticeId: string): Promise<PushTarget[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.NOTICE_PUSH_TARGETS, {
    method: 'POST',
    query: { limit: MAX_PUSH_TARGETS },
    body: { p_notice_id: noticeId },
  })
  return z
    .array(PushTargetRowSchema)
    .parse(rows)
    .map((row) => ({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }))
}

const AudienceRowSchema = z.object({
  project_id: z.string(),
  name: z.string(),
  in_all: z.boolean(),
  resident_ids: z.array(z.string()),
})

/** The projects the caller may send a notice to, by name, with the people it would reach. */
export async function loadNoticeAudience(event: H3Event): Promise<NoticeAudience[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.NOTICE_AUDIENCE, {
    method: 'POST',
    query: { limit: MAX_AUDIENCE },
    body: {},
  })
  const parsed = z.array(AudienceRowSchema).parse(rows)
  logIfCapped(parsed, MAX_AUDIENCE, 'The audience of a notice')
  return parsed
    .map((row) => ({
      projectId: row.project_id,
      name: row.name,
      inAll: row.in_all,
      residentIds: row.resident_ids,
    }))
}

// ─── Discord ─────────────────────────────────────────────────────────────────

/** One chosen project of a notice whose thread is to get it, as its post needs it. */
export interface NoticeProjectPost extends NoticeThreadPost {
  projectId: string
}

/** A chosen project of a notice, as read with it. */
const NoticeProjectRowSchema = z.object({
  project_id: z.string(),
  discord_expected: z.boolean(),
  discord_message_id: z.string().nullable(),
  // Null when the caller cannot read the project.
  projects: z.object({ discord_thread_id: z.string().nullable() }).nullable(),
})

/** What a notice's projects are read with, embedded. */
const NOTICE_PROJECTS_SELECT =
  'notice_projects(project_id,discord_expected,discord_message_id,projects(discord_thread_id))'

/**
 * The chosen projects whose thread is to get the notice. A notice saved before
 * office reports — or by the code deployed before them — expects no post on
 * any thread: it is never offered for Discord, nor posted there.
 */
function discordProjects(rows: z.infer<typeof NoticeProjectRowSchema>[]): NoticeProjectPost[] {
  return rows
    .filter((row) => row.discord_expected)
    .map((row) => ({
      projectId: row.project_id,
      threadId: row.projects?.discord_thread_id ?? null,
      discordMessageId: row.discord_message_id,
    }))
}

/** A saved notice, with what posting it to each chosen project's thread needs. */
export interface NoticeToPublish {
  id: string
  kind: NoticeKind
  authorId: string
  authorName: string
  body: string
  createdAt: string
  audioPath: string | null
  /** None for a notice to «Todos», or one from before office reports. */
  projects: NoticeProjectPost[]
}

const PublishRowSchema = z.object({
  id: z.string(),
  kind: z.enum(NoticeKind),
  created_by: z.string(),
  author_name: z.string(),
  body: z.string(),
  created_at: z.string(),
  audio_path: z.string().nullable(),
  notice_projects: z.array(NoticeProjectRowSchema),
})

/** The notice to post, or null when it does not exist or is not the caller's to read. */
export async function findNoticeToPublish(
  event: H3Event,
  noticeId: string,
): Promise<NoticeToPublish | null> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.NOTICES, {
    query: {
      select: `id,kind,created_by,author_name,body,created_at,audio_path,${NOTICE_PROJECTS_SELECT}`,
      id: `eq.${noticeId}`,
      limit: 1,
    },
  })
  const [row] = z.array(PublishRowSchema).parse(rows)
  if (!row) return null
  return {
    id: row.id,
    kind: row.kind,
    authorId: row.created_by,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
    audioPath: row.audio_path,
    projects: discordProjects(row.notice_projects),
  }
}

/** Records the message a project's thread got. Only the sender may; the first one stays. */
export async function markNoticePosted(
  event: H3Event,
  noticeId: string,
  projectId: string,
  messageId: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.MARK_NOTICE_POSTED, {
    method: 'POST',
    body: { p_notice_id: noticeId, p_project_id: projectId, p_message_id: messageId },
  })
}

// ─── The recipient's side ────────────────────────────────────────────────────

const ResidentNoticeRowSchema = z.object({
  id: z.string(),
  kind: z.enum(NoticeKind),
  author_name: z.string(),
  body: z.string(),
  created_at: z.string(),
  audio_path: z.string().nullable(),
  // The caller's own receipt: exactly one, by the filter below.
  notice_recipients: z.tuple([z.object({ read_at: z.string().nullable() })]),
})

/**
 * The notices sent to `userId` since `since` that they have not confirmed,
 * newest first. Filtered by recipient explicitly: a supervisor's policies let
 * them read every notice, and a sender reads her own, but "mine" is a narrower
 * question.
 */
export async function listMyNotices(
  event: H3Event,
  userId: string,
  since: Date,
): Promise<ResidentNotice[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.NOTICES, {
    query: {
      select:
        'id,kind,author_name,body,created_at,audio_path,notice_recipients!inner(user_id,read_at)',
      'notice_recipients.user_id': `eq.${userId}`,
      'notice_recipients.read_at': 'is.null',
      created_at: `gte.${since.toISOString()}`,
      order: 'created_at.desc',
      limit: MAX_RESIDENT_NOTICES,
    },
  })
  return z
    .array(ResidentNoticeRowSchema)
    .parse(rows)
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      authorName: row.author_name,
      body: row.body,
      createdAt: row.created_at,
      readAt: row.notice_recipients[0].read_at,
      hasAudio: row.audio_path !== null,
    }))
}

const AudioPathRowSchema = z.object({ audio_path: z.string().nullable() })

/**
 * Where a notice's audio is stored, or null when it has none — or when the
 * caller may not read the notice: its recipients, its sender and the
 * supervisors only.
 */
export async function findNoticeAudioPath(
  event: H3Event,
  noticeId: string,
): Promise<string | null> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.NOTICES, {
    query: { select: 'audio_path', id: `eq.${noticeId}`, limit: 1 },
  })
  return z.array(AudioPathRowSchema).parse(rows)[0]?.audio_path ?? null
}

/** «Entendido». Saying it again changes nothing; a notice sent to someone else is refused. */
export async function acknowledgeNotice(event: H3Event, noticeId: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.ACKNOWLEDGE_NOTICE, {
    method: 'POST',
    body: { p_notice_id: noticeId },
  })
}

// ─── The office's side ───────────────────────────────────────────────────────

const StatusRowSchema = z.object({
  id: z.string(),
  author_name: z.string(),
  body: z.string(),
  created_at: z.string(),
  recipients: z.number(),
  read: z.number(),
})

const SentDetailRowSchema = z.object({
  id: z.string(),
  kind: z.enum(NoticeKind),
  created_by: z.string(),
  audio_path: z.string().nullable(),
  notice_projects: z.array(NoticeProjectRowSchema),
})

/**
 * The most recent notices the caller may follow — every one for a supervisor,
 * her own for a regional leader — newest first, with how many received and
 * confirmed each, how many chosen threads still lack it, and how many chosen
 * projects have no thread to post it to.
 */
export async function listSentNotices(event: H3Event, userId: string): Promise<SentNotice[]> {
  const statusRows = await supabaseRequest(event, SupabaseApi.REST, Rpc.NOTICE_STATUS, {
    method: 'POST',
    body: { p_limit: MAX_SENT_NOTICES },
  })
  const statuses = z.array(StatusRowSchema).parse(statusRows)
  if (statuses.length === 0) return []

  // The counts need the database's own rights; the rest is read like any row.
  const detailRows = await supabaseRequest(event, SupabaseApi.REST, Table.NOTICES, {
    query: {
      select: `id,kind,created_by,audio_path,${NOTICE_PROJECTS_SELECT}`,
      id: `in.(${statuses.map((row) => row.id).join(',')})`,
      limit: statuses.length,
    },
  })
  const details = new Map(
    z
      .array(SentDetailRowSchema)
      .parse(detailRows)
      .map((row) => [row.id, row]),
  )

  return statuses.map((row) => {
    const detail = details.get(row.id)
    const discord = discordPublication(discordProjects(detail?.notice_projects ?? []))
    return {
      id: row.id,
      kind: detail?.kind ?? NoticeKind.NOTICE,
      authorName: row.author_name,
      body: row.body,
      createdAt: row.created_at,
      recipients: row.recipients,
      read: row.read,
      hasAudio: (detail?.audio_path ?? null) !== null,
      unpostedProjects: missingOnDiscord(discord),
      threadlessProjects: discord.threadless,
      mine: detail?.created_by === userId,
    }
  })
}

const UnreadRowSchema = z.object({ name: z.string() })

/** The names of whoever has not confirmed the notice yet, alphabetically. */
export async function listUnreadRecipients(event: H3Event, noticeId: string): Promise<string[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.NOTICE_UNREAD, {
    method: 'POST',
    query: { limit: MAX_UNREAD },
    body: { p_notice_id: noticeId },
  })
  return z
    .array(UnreadRowSchema)
    .parse(rows)
    .map((row) => row.name)
}
