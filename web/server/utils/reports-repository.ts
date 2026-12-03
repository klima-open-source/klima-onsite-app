/**
 * Where reports are kept: every read and write of report data against the
 * database and file storage, and the only file that knows their column names.
 *
 * Rows are parsed on the way in (`*RowSchema`) and mapped to the app's own
 * types, so nothing outside this file sees a snake_case field — and a column
 * that changes shape fails here, loudly, instead of somewhere in a template.
 */
import type { H3Event } from 'h3'
import type { Page } from '~/features/assignments/types'
import type { ReminderSlot } from '~/features/reports/reminders'
import type {
  Blocker,
  BoardMomentRow,
  MyBlocker,
  PendingMomentReminderRow,
  PendingReminderRow,
  Project,
} from '~/features/reports/types'
import type { DayMessage } from '~/features/reports/discord-message'
import type { Extraction } from '~/features/reports/extraction'
import type { AssignedSpan, ComplianceRow, MonthReport } from '~/features/ranking/types'
import type {
  CrewEntry,
  LocationPing,
  MediaUpload,
  PushTarget,
  ReportActivity,
  ReportSubmission,
} from '~/features/reports/schemas'
import type {
  FieldStatus,
  OperatingFarmItem,
  ProjectSchedule,
  SolarversoProject,
  SolarversoReport,
  SolarversoReportTarget,
  SolarversoSyncItem,
} from '~/features/schedule/types'
import { z } from 'zod'
import { APP_UTC_OFFSET } from '~/config/app'
import { logger } from '~/core/logger'
import { Region } from '~/features/assignments/types'
import { WEEKLY_POSSIBLE } from '~/features/ranking/compliance'
import { hangsOnTranscripts, monthRange, wasHeard } from '~/features/ranking/on-time'
import { siteOf } from '~/features/reports/location'
import {
  AbsenceSchema,
  CrewEntrySchema,
  OvertimeSchema,
  SafetyObservationSchema,
} from '~/features/reports/schemas'
import {
  ActivityStatus,
  BlockerStatus,
  MediaKind,
  ReportMoment,
  ReportType,
  SiteStatus,
  VarianceReason,
} from '~/features/reports/types'
import { scheduleOf } from '~/features/schedule/progress'
import { logIfCapped } from '~~/server/utils/capacity'
import { apiError } from '~~/server/utils/api-error'
import {
  isMissingColumn,
  isStorageDuplicate,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

const REPORT_MEDIA_BUCKET = 'report-media'

enum Table {
  PROJECTS = '/projects',
  REPORTS = '/reports',
  REPORT_MEDIA = '/report_media',
  BLOCKERS = '/blockers',
  PUSH_SUBSCRIPTIONS = '/push_subscriptions',
  PROJECT_ASSIGNMENTS = '/project_assignments',
}

enum Rpc {
  SUBMIT_REPORT = '/rpc/submit_report',
  MARK_PUBLISHED = '/rpc/mark_report_published',
  MARK_MEDIA_PUBLISHED = '/rpc/mark_media_published',
  SAVE_MEDIA_TRANSCRIPT = '/rpc/save_media_transcript',
  SAVE_RESIDENT_TEXT = '/rpc/save_resident_text',
  APPLY_REPORT_EXTRACTION = '/rpc/apply_report_extraction',
  RECORD_REVIEW_FAILURE = '/rpc/record_review_failure',
  RECORD_DAY_MESSAGE = '/rpc/record_day_message',
  RECORD_SITE_DAY_MESSAGE = '/rpc/record_site_day_message',
  RECORD_MEDIA_POSTS = '/rpc/record_media_posts',
  PROJECT_DAY_REPORTS = '/rpc/project_day_reports',
  PROJECT_DAY_BOARD = '/rpc/project_day_board',
  WEEKLY_COMPLIANCE = '/rpc/weekly_compliance',
  MY_ACCOUNTS = '/rpc/my_accounts',
  RECORD_LOCATION_PINGS = '/rpc/record_location_pings',
  DELETE_PUSH_SUBSCRIPTION = '/rpc/delete_push_subscription',
  REPLACE_PUSH_SUBSCRIPTION = '/rpc/replace_push_subscription',
  PENDING_MOMENT_REMINDERS = '/rpc/pending_moment_reminders',
  PENDING_OFFICE_REMINDERS = '/rpc/pending_office_reminders',
  CLAIM_REMINDER_SLOTS = '/rpc/claim_reminder_slots',
  RELEASE_REMINDER_SLOTS = '/rpc/release_reminder_slots',
  FORGET_PUSH_SUBSCRIPTION = '/rpc/forget_push_subscription',
  APPLY_SOLARVERSO_SYNC = '/rpc/apply_solarverso_sync',
  APPLY_OPERATING_FARMS = '/rpc/apply_operating_farms',
  SOLARVERSO_REPORT_TARGETS = '/rpc/solarverso_report_targets',
  APPLY_SOLARVERSO_REPORTS = '/rpc/apply_solarverso_reports',
}

/** One project per person: the database allows no more. */
const MAX_ASSIGNED_PROJECTS = 1
const MAX_BLOCKERS_PER_REPORT = 100
/** Every active project, a few hundred at most. */
const MAX_PROJECTS = 500
/** The board: a row per project and moment. */
const MAX_BOARD_ROWS = 3 * MAX_PROJECTS

// ─── Rows, as the database sends them ────────────────────────────────────────

const BlockerRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  description: z.string(),
  category: z.enum(VarianceReason),
  owner: z.string().nullable(),
  due_date: z.string().nullable(),
  status: z.enum(BlockerStatus),
  opened_report_id: z.string().nullable(),
  closed_report_id: z.string().nullable(),
  created_at: z.string(),
})

const ProjectRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  region: z.enum(Region).nullable(),
  site_latitude: z.number().nullable(),
  site_longitude: z.number().nullable(),
  site_codes: z.array(z.string()),
  site_thread_codes: z.array(z.string()),
  // Not asked for when the caller's report closes none.
  blockers: z.array(BlockerRowSchema).default([]),
})

const MediaRowSchema = z.object({
  id: z.string(),
  kind: z.enum(MediaKind),
  storage_path: z.string(),
  mime: z.string(),
  discord_message_id: z.string().nullable(),
  transcript: z.string().nullable(),
  posts: z.array(z.object({ project_id: z.string(), discord_message_id: z.string() })),
})

/** A list read from a jsonb column: an item that does not fit is dropped, not the whole day. */
export function lenientList<T extends z.ZodType>(schema: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = schema.safeParse(item)
        return parsed.success ? [parsed.data as z.output<T>] : []
      }),
    )
}

/** Whose report: one saved before the database stamped a type is the site's. */
const ReportTypeColumn = z.enum(ReportType).catch(ReportType.SITE)

const ReportRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  author_id: z.string(),
  author_name: z.string(),
  report_type: ReportTypeColumn,
  moment: z.enum(ReportMoment),
  report_date: z.string(),
  captured_at: z.string(),
  crew: z.array(CrewEntrySchema),
  discord_message_id: z.string().nullable(),
  resident_text: z.string().nullable(),
  extracted_at: z.string().nullable(),
  review_count: z.number(),
  extraction_failed: z.boolean(),
  project: z.object({ code: z.string(), name: z.string() }),
  activities: z.array(
    z.object({
      description: z.string(),
      company: z.string(),
      status: z.enum(ActivityStatus),
      planned: z.boolean(),
      progress_pct: z.number().nullable(),
      variance_reason: z.enum(VarianceReason).nullable(),
    }),
  ),
  media: z.array(MediaRowSchema),
})

const ReportOwnerRowSchema = z.object({ project_id: z.string(), author_id: z.string() })

const BoardMomentRowSchema = z.object({
  project_id: z.string(),
  code: z.string(),
  name: z.string(),
  region: z.enum(Region).nullable(),
  assignees: z.array(z.string()),
  moment: z.enum(ReportMoment).nullable(),
  reports: z.number(),
  last_at: z.string().nullable(),
  last_by: z.string().nullable(),
  last_site_status: z.enum(SiteStatus).nullable(),
  open_blockers: z.array(z.string()),
  site_codes: z.array(z.string()),
  // A database before 20261202080000 has none: nothing to show yet.
  safety_pendings: z.array(z.string()).catch([]),
})

type BlockerRow = z.infer<typeof BlockerRowSchema>

// ─── Mapping ─────────────────────────────────────────────────────────────────

function toBlocker(row: BlockerRow): Blocker {
  return {
    id: row.id,
    projectId: row.project_id,
    description: row.description,
    category: row.category,
    owner: row.owner,
    dueDate: row.due_date,
    status: row.status,
    createdAt: row.created_at,
  }
}

const BLOCKER_COLUMNS =
  'id,project_id,description,category,owner,due_date,status,opened_report_id,closed_report_id,created_at'

// ─── Projects ────────────────────────────────────────────────────────────────

/**
 * The project the user is assigned to today, with the open blockers their
 * report may close (`reasons`, from `reasonsClosedBy`: the app cached on phones
 * offers these to close, and a report that closes another is refused) and the
 * codes of its terrain: a list of one, or of none. Still a list because the app
 * a phone has in its cache reads it as one. Filtered by assignment explicitly:
 * a coordinator's policies let them read every project, and a resident's the
 * one they just left and the rest of her terrain, but "my project" is a
 * narrower question than "what may I see".
 */
export async function listAssignedProjects(
  event: H3Event,
  userId: string,
  reasons: readonly VarianceReason[],
): Promise<Project[]> {
  const columns = 'id,code,name,region,site_latitude,site_longitude,site_codes,site_thread_codes,project_assignments!inner(user_id)'
  const blockers: Record<string, string> =
    reasons.length > 0
      ? {
          'blockers.status': `eq.${BlockerStatus.OPEN}`,
          'blockers.category': `in.(${reasons.join(',')})`,
          'blockers.order': 'created_at',
        }
      : {}
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: {
      select: reasons.length > 0 ? `${columns},blockers(${BLOCKER_COLUMNS})` : columns,
      'project_assignments.user_id': `eq.${userId}`,
      'project_assignments.ended_at': 'is.null',
      ...blockers,
      active: 'eq.true',
      order: 'code',
      limit: MAX_ASSIGNED_PROJECTS,
    },
  })

  return z
    .array(ProjectRowSchema)
    .parse(rows)
    .map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      region: row.region,
      site: siteOf(row.site_latitude, row.site_longitude),
      openBlockers: row.blockers.map(toBlocker),
      siteCodes: row.site_codes,
      siteThreadCodes: row.site_thread_codes,
    }))
}

// ─── Saving ──────────────────────────────────────────────────────────────────

/**
 * Saves the report with its activities and blocker changes in one transaction.
 * Safe to call again with the same report: the second call changes nothing.
 * Who wrote it, and the name shown for them, come from the session — the
 * database sets both, so neither can be claimed from the request. Likewise the
 * day, the moment and the site stamp: they come from the capture time.
 * `clientCapturedAt` is what the phone's clock said when it differed from the
 * time saved, null when it did not.
 */
export async function saveReport(
  event: H3Event,
  submission: ReportSubmission,
  clientCapturedAt: string | null,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.SUBMIT_REPORT, {
    method: 'POST',
    body: { payload: { ...submission, clientCapturedAt } },
  })
}

export interface MediaFile {
  id: string
  kind: MediaKind
  mime: string
  extension: string
  data: Blob
  /** Where the phone was when it took the file; null when it could not say. */
  location: MediaUpload['location']
}

/**
 * Stores a photo or voice note and links it to its report. Safe to repeat: a
 * retry after a dropped connection finds the file already there and moves on.
 */
export async function saveReportMedia(
  event: H3Event,
  reportId: string,
  userId: string,
  file: MediaFile,
): Promise<void> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.REPORTS, {
    query: { select: 'project_id,author_id', id: `eq.${reportId}`, limit: 1 },
  })
  const report = z.array(ReportOwnerRowSchema).parse(rows)[0]

  if (!report) throw apiError('NOT_FOUND', 'El reporte de este archivo aún no está guardado.')
  if (report.author_id !== userId) {
    throw apiError('FORBIDDEN', 'Solo quien escribió el reporte puede adjuntarle archivos.')
  }

  const storagePath = `${report.project_id}/${reportId}/${file.id}.${file.extension}`

  await supabaseRequest(
    event,
    SupabaseApi.STORAGE,
    `/object/${REPORT_MEDIA_BUCKET}/${storagePath}`,
    {
      method: 'POST',
      body: file.data,
      headers: { 'Content-Type': file.mime },
      // The retry of an upload that did finish finds the file in place. That is
      // success, not a conflict — and files are never overwritten.
      tolerate: isStorageDuplicate,
    },
  )

  await supabaseRequest(event, SupabaseApi.REST, Table.REPORT_MEDIA, {
    method: 'POST',
    query: { on_conflict: 'id' },
    headers: { Prefer: 'resolution=ignore-duplicates' },
    body: {
      id: file.id,
      report_id: reportId,
      kind: file.kind,
      storage_path: storagePath,
      mime: file.mime,
      latitude: file.location?.latitude ?? null,
      longitude: file.location?.longitude ?? null,
      accuracy_m: file.location?.accuracyM ?? null,
    },
  })
}

// ─── Publishing ──────────────────────────────────────────────────────────────

export interface StoredMedia {
  id: string
  kind: MediaKind
  storagePath: string
  mime: string
  /** Set once this file has been posted: in every thread of its terrain. */
  discordMessageId: string | null
  /** What a voice note says, once transcribed: empty when nothing in it is speech. */
  transcript: string | null
  /** The threads of its terrain it already went out in, by project, with the message that carried it. */
  posts: Array<{ projectId: string; messageId: string }>
}

/** One saved report with what reviewing and posting it need. */
export interface PublishableReport {
  id: string
  projectId: string
  /** `0054 Magangué Occidente`. */
  projectName: string
  authorId: string
  authorName: string
  reportDate: string
  /** Whose report, as the database stamped it from the sender's role: it decides the review's list. */
  reportType: ReportType
  /** The part of the day the server filed it under, from the capture time. */
  moment: ReportMoment
  capturedAt: string
  /** Set once the report has gone out: in the day's message of every thread of its terrain. */
  discordMessageId: string | null
  /** What the resident typed instead of speaking. */
  residentText: string | null
  /** When a review last saved what Claude extracted; null while none has. */
  extractedAt: string | null
  /** How many reviews it had, failed ones included. */
  reviewCount: number
  /** The last review could not finish. What an earlier one saved, if any, is kept. */
  extractionFailed: boolean
  /** What it holds now: typed by the old form, or what a review read. */
  activities: ReportActivity[]
  crew: CrewEntry[]
  media: StoredMedia[]
}

const REPORT_SELECT =
  '*,project:projects(code,name),activities:report_activities(*),media:report_media(id,kind,storage_path,mime,discord_message_id,transcript,posts:report_media_posts(project_id,discord_message_id))'

/** A resident writes three reports a day; this is a guard, not a page size. */
const MAX_REPORTS_PER_DAY = 20

type ReportRow = z.infer<typeof ReportRowSchema>

function toPublishableReport(row: ReportRow): PublishableReport {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: `${row.project.code} ${row.project.name}`,
    authorId: row.author_id,
    authorName: row.author_name,
    reportType: row.report_type,
    moment: row.moment,
    capturedAt: row.captured_at,
    reportDate: row.report_date,
    discordMessageId: row.discord_message_id,
    residentText: row.resident_text,
    extractedAt: row.extracted_at,
    reviewCount: row.review_count,
    extractionFailed: row.extraction_failed,
    activities: row.activities.map((activity) => ({
      description: activity.description,
      company: activity.company,
      status: activity.status,
      planned: activity.planned,
      progressPct: activity.progress_pct,
      varianceReason: activity.variance_reason,
    })),
    crew: row.crew,
    media: row.media.map((item) => ({
      id: item.id,
      kind: item.kind,
      storagePath: item.storage_path,
      mime: item.mime,
      discordMessageId: item.discord_message_id,
      transcript: item.transcript,
      posts: item.posts.map((post) => ({
        projectId: post.project_id,
        messageId: post.discord_message_id,
      })),
    })),
  }
}

async function findReports(
  event: H3Event,
  filters: Record<string, string>,
): Promise<PublishableReport[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.REPORTS, {
    query: {
      select: REPORT_SELECT,
      ...filters,
      'activities.order': 'position',
      'media.order': 'created_at',
      order: 'captured_at',
      limit: MAX_REPORTS_PER_DAY,
    },
  })
  return z.array(ReportRowSchema).parse(rows).map(toPublishableReport)
}

/** A saved report, or null when it does not exist (or is not the caller's to see). */
export async function findPublishableReport(
  event: H3Event,
  reportId: string,
): Promise<PublishableReport | null> {
  return (await findReports(event, { id: `eq.${reportId}` }))[0] ?? null
}

/** Everything one person reported on one project on one day, oldest first. */
export function findDayReports(
  event: H3Event,
  day: Pick<PublishableReport, 'projectId' | 'authorId' | 'reportDate'>,
): Promise<PublishableReport[]> {
  return findReports(event, {
    project_id: `eq.${day.projectId}`,
    author_id: `eq.${day.authorId}`,
    report_date: `eq.${day.reportDate}`,
  })
}

const DayReportRowSchema = z.object({
  report_type: ReportTypeColumn,
  author_name: z.string(),
  moment: z.enum(ReportMoment),
  captured_at: z.string(),
  site_status: z.enum(SiteStatus),
  site_distance_m: z.number().nullable(),
  resident_text: z.string().nullable(),
  notes: z.string().nullable(),
  crew: lenientList(CrewEntrySchema),
  absences: lenientList(AbsenceSchema),
  overtime: lenientList(OvertimeSchema),
  achievements: z.array(z.string()),
  activities: z.array(
    z.object({
      description: z.string(),
      status: z.enum(ActivityStatus),
      progress_pct: z.number().nullable(),
      variance_reason: z.enum(VarianceReason).nullable(),
    }),
  ),
  problems: z.array(
    z.object({
      description: z.string(),
      category: z.enum(VarianceReason),
      owner: z.string().nullable().catch(null),
      due_date: z.string().nullable().catch(null),
    }),
  ),
  transcripts: z.array(z.string()),
  voice_notes: z.number(),
  safety_topic: z.string().nullable().catch(null),
  talk_attendees: z.number().nullable().catch(null),
  safety_observations: lenientList(SafetyObservationSchema),
})

const SiteDayProjectRowSchema = z.object({
  project_id: z.string(),
  code: z.string(),
  name: z.string(),
  discord_thread_id: z.string().nullable(),
  message_id: z.string().nullable(),
})

const ProjectDaySchema = z.object({
  code: z.string(),
  name: z.string(),
  site: z.array(SiteDayProjectRowSchema),
  reports: z.array(DayReportRowSchema),
})

/** One project of a terrain on a day: its thread, and the day's message in it. */
export interface SiteDayProject {
  projectId: string
  code: string
  name: string
  /** Null for a project without a Discord thread. */
  threadId: string | null
  /** Null until one is recorded. */
  messageId: string | null
}

/** A project's day as its Discord message is written from it. */
export interface ProjectDay {
  /** Everything but the time it is written at, as the message of the project asked for says it. */
  day: Omit<DayMessage, 'now'>
  /** Every project of its terrain, by code, the one asked for included. */
  site: SiteDayProject[]
}

/**
 * Every report of a project's terrain that day, by anyone, with what each said,
 * and each project of the terrain with its thread and its message of the day.
 * The database answers whoever reads the terrain, and an author moved away for
 * a day she reported in — her late reports edit that day's messages too, which
 * must not lose everyone else's.
 */
export async function loadProjectDay(
  event: H3Event,
  projectId: string,
  date: string,
): Promise<ProjectDay> {
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.PROJECT_DAY_REPORTS, {
    method: 'POST',
    body: { p_project_id: projectId, p_date: date },
  })
  if (answer === null) throw apiError('NOT_FOUND', 'Esa obra no existe.')

  const row = ProjectDaySchema.parse(answer)
  return {
    site: row.site.map((project) => ({
      projectId: project.project_id,
      code: project.code,
      name: project.name,
      threadId: project.discord_thread_id,
      messageId: project.message_id,
    })),
    day: {
      projectCode: row.code,
      projectName: row.name,
      siteCodes: row.site.map((project) => project.code),
      reportDate: date,
      reports: row.reports.map((report) => ({
        type: report.report_type,
        moment: report.moment,
        authorName: report.author_name,
        capturedAt: report.captured_at,
        siteStatus: report.site_status,
        siteDistanceM: report.site_distance_m,
        activities: report.activities.map((activity) => ({
          description: activity.description,
          status: activity.status,
          progressPct: activity.progress_pct,
          varianceReason: activity.variance_reason,
        })),
        problems: report.problems.map((problem) => ({
          description: problem.description,
          category: problem.category,
          owner: problem.owner,
          dueDate: problem.due_date,
        })),
        achievements: report.achievements,
        crew: report.crew,
        absences: report.absences,
        overtime: report.overtime,
        notes: report.notes,
        transcripts: report.transcripts,
        residentText: report.resident_text,
        voiceNotes: report.voice_notes,
        safetyTopic: report.safety_topic,
        talkAttendees: report.talk_attendees,
        safetyObservations: report.safety_observations,
      })),
    },
  }
}

/**
 * Records the message of the day of `reportId`'s project and returns the one
 * that stayed: the first recorded, unless `replace` (for one Discord no longer
 * has). The database takes the project and the day from the report, and only
 * from its author.
 */
export async function recordDayMessage(
  event: H3Event,
  reportId: string,
  messageId: string,
  replace: boolean,
): Promise<string> {
  const stored = await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_DAY_MESSAGE, {
    method: 'POST',
    body: { p_report_id: reportId, p_message_id: messageId, p_replace: replace },
  })
  return z.string().parse(stored)
}

/**
 * The same, for another project of the report's terrain: its message of the
 * day, in its own thread. The database refuses a project of another terrain.
 */
export async function recordSiteDayMessage(
  event: H3Event,
  reportId: string,
  projectId: string,
  messageId: string,
  replace: boolean,
): Promise<string> {
  const stored = await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_SITE_DAY_MESSAGE, {
    method: 'POST',
    body: {
      p_report_id: reportId,
      p_project_id: projectId,
      p_message_id: messageId,
      p_replace: replace,
    },
  })
  return z.string().parse(stored)
}

/**
 * Records that these files of one report went out in one message in
 * `projectId`'s thread: a retry, however late, posts them only where they are
 * missing. The first record stays.
 */
export async function recordMediaPosts(
  event: H3Event,
  mediaIds: string[],
  projectId: string,
  messageId: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_MEDIA_POSTS, {
    method: 'POST',
    body: { p_media_ids: mediaIds, p_project_id: projectId, p_message_id: messageId },
  })
}

const BlockerReasonRowSchema = z.object({ id: z.string(), category: z.enum(VarianceReason) })

/**
 * Which of these blockers are open in the project, with their reason, for a
 * report that says it closes them: what its type may not close is left out
 * before it is saved. Ids of another project, or already closed, are not there
 * (the report would not close them either).
 */
export async function findOpenBlockerReasons(
  event: H3Event,
  projectId: string,
  blockerIds: readonly string[],
): Promise<Array<{ id: string; category: VarianceReason }>> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.BLOCKERS, {
    query: {
      select: 'id,category',
      project_id: `eq.${projectId}`,
      status: `eq.${BlockerStatus.OPEN}`,
      id: `in.(${blockerIds.join(',')})`,
      limit: MAX_BLOCKERS_PER_REPORT,
    },
  })
  return z.array(BlockerReasonRowSchema).parse(rows)
}

const OpenBlockerRowSchema = z.object({ id: z.string(), description: z.string() })

/**
 * The project's open blockers of these reasons (`reasonsClosedBy`), oldest
 * first, for a review of `reportId` to close; none at all for a review that
 * closes none. Those the report itself opened are left out: its review writes
 * them anew from what was said, and one listed as already open would be dropped.
 */
export async function findOpenBlockers(
  event: H3Event,
  projectId: string,
  reportId: string,
  reasons: readonly VarianceReason[],
): Promise<Array<{ id: string; description: string }>> {
  if (reasons.length === 0) return []
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.BLOCKERS, {
    query: {
      select: 'id,description',
      project_id: `eq.${projectId}`,
      status: `eq.${BlockerStatus.OPEN}`,
      category: `in.(${reasons.join(',')})`,
      or: `(opened_report_id.is.null,opened_report_id.neq.${reportId})`,
      order: 'created_at',
      limit: MAX_BLOCKERS_PER_REPORT,
    },
  })
  return z.array(OpenBlockerRowSchema).parse(rows)
}

/** «Lo que pediste», a page at a time: a resident opens a few a day. */
const MY_BLOCKERS_PAGE_SIZE = 30

/**
 * A reason this server does not know yet (a database ahead of it) reads as
 * «otro» and is logged: one row never fails the person's whole page.
 */
const LenientReasonColumn = z.string().transform((value): VarianceReason => {
  const known = z.enum(VarianceReason).safeParse(value)
  if (known.success) return known.data
  logger.error('blockers', new Error(`Unknown blocker reason read as «otro»: ${value}`))
  return VarianceReason.OTHER
})

const MyBlockerRowSchema = z.object({
  id: z.string(),
  description: z.string(),
  category: LenientReasonColumn,
  status: z.enum(BlockerStatus),
  created_at: z.string(),
  closed_at: z.string().nullable(),
  // The closing report, as the caller may read it (RLS): none while open, none for a report out of her sight.
  closer: z.object({ author_name: z.string() }).nullable(),
})

/**
 * Which accounts are hers: every account ever bound to her person (the phones she entered on, the email accounts the
 * office joined to her) — or just the session's own for someone with no person, and none for a retired person. The
 * database knows from the session alone, so nothing here can name anyone else.
 */
export async function listMyAccountIds(event: H3Event): Promise<string[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.MY_ACCOUNTS, { method: 'POST', body: {} })
  return z.array(z.string()).parse(rows)
}

/**
 * The blockers opened from any of `accountIds` — hers, wherever she opened them (each by her own
 * report, as `opened_by` records) — newest first, a page of them and whether more follow — with who
 * closed each one: the name its closing report was signed with. The policies
 * still decide what is read; asking only for hers is what makes it «mine».
 */
export async function listMyBlockers(
  event: H3Event,
  accountIds: string[],
  page: number,
): Promise<Page<MyBlocker>> {
  if (accountIds.length === 0) return { items: [], hasMore: false }
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.BLOCKERS, {
    query: {
      // The hint names the one relation meant: a blocker joins reports twice (opened and closed).
      select:
        'id,description,category,status,created_at,closed_at,closer:reports!blockers_closed_report_id_fkey(author_name)',
      opened_by: `in.(${accountIds.join(',')})`,
      order: 'created_at.desc,id.desc',
      // One row more than a page: it says whether another follows.
      limit: MY_BLOCKERS_PAGE_SIZE + 1,
      offset: (page - 1) * MY_BLOCKERS_PAGE_SIZE,
    },
  })
  const parsed = z.array(MyBlockerRowSchema).parse(rows)
  return {
    items: parsed.slice(0, MY_BLOCKERS_PAGE_SIZE).map((row) => ({
      id: row.id,
      description: row.description,
      category: row.category,
      status: row.status,
      openedAt: row.created_at,
      closedAt: row.closed_at,
      closedByName: row.closer?.author_name ?? null,
    })),
    hasMore: parsed.length > MY_BLOCKERS_PAGE_SIZE,
  }
}

export async function downloadReportMedia(event: H3Event, storagePath: string): Promise<Blob> {
  const file = await supabaseRequest(
    event,
    SupabaseApi.STORAGE,
    `/object/authenticated/${REPORT_MEDIA_BUCKET}/${storagePath}`,
    { responseType: 'blob' },
  )

  if (!(file instanceof Blob)) throw apiError('SERVER_ERROR', 'No pudimos leer un archivo adjunto.')
  return file
}

export async function markReportPublished(
  event: H3Event,
  reportId: string,
  messageId: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.MARK_PUBLISHED, {
    method: 'POST',
    body: { p_report_id: reportId, p_message_id: messageId },
  })
}

export async function markMediaPublished(
  event: H3Event,
  mediaId: string,
  messageId: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.MARK_MEDIA_PUBLISHED, {
    method: 'POST',
    body: { p_media_id: mediaId, p_message_id: messageId },
  })
}

/** Keeps what a voice note says, so it is transcribed (and paid for) once. */
export async function saveTranscript(
  event: H3Event,
  mediaId: string,
  transcript: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.SAVE_MEDIA_TRANSCRIPT, {
    method: 'POST',
    body: { p_media_id: mediaId, p_transcript: transcript.slice(0, 10_000) },
  })
}

// ─── Reviewing ───────────────────────────────────────────────────────────────
// Reports have no update policy: these functions are the whole of what may
// change in one after it was sent, only by its author and only while it is new.

/** What the resident typed instead of speaking; null clears it. */
export async function saveResidentText(
  event: H3Event,
  reportId: string,
  text: string | null,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.SAVE_RESIDENT_TEXT, {
    method: 'POST',
    body: { p_report_id: reportId, p_text: text },
  })
}

/** Replaces what an earlier review saved: each review hears the whole report. */
export async function saveExtraction(
  event: H3Event,
  reportId: string,
  extraction: Extraction,
  reviewMs: number,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.APPLY_REPORT_EXTRACTION, {
    method: 'POST',
    body: {
      p_report_id: reportId,
      p_extraction: extraction,
      p_review_ms: Math.round(reviewMs),
    },
  })
}

/** A review that could not finish: counted and timed, and what was saved before is kept. */
export async function recordReviewFailure(
  event: H3Event,
  reportId: string,
  reviewMs: number,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_REVIEW_FAILURE, {
    method: 'POST',
    body: { p_report_id: reportId, p_review_ms: Math.round(reviewMs) },
  })
}

// ─── Board ───────────────────────────────────────────────────────────────────

/**
 * The day on the board, as the database adds it up for whoever asks: one row
 * per terrain and moment with reports, one without a moment for a terrain with
 * none.
 */
export async function loadDayBoard(event: H3Event, date: string): Promise<BoardMomentRow[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.PROJECT_DAY_BOARD, {
    method: 'POST',
    query: { limit: MAX_BOARD_ROWS },
    body: { p_date: date },
  })

  const parsed = z.array(BoardMomentRowSchema).parse(rows)
  logIfCapped(parsed, MAX_BOARD_ROWS, 'The board')

  return parsed
    .map((row) => ({
      projectId: row.project_id,
      code: row.code,
      name: row.name,
      region: row.region,
      assignees: row.assignees,
      moment: row.moment,
      reports: row.reports,
      lastAt: row.last_at,
      lastBy: row.last_by,
      lastSiteStatus: row.last_site_status,
      openBlockers: row.open_blockers,
      siteCodes: row.site_codes,
      safetyPendings: row.safety_pendings,
    }))
}

const FieldStatusRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  solarverso_id: z.number().nullable(),
  site_codes: z.array(z.string()),
  keeps_site_work: z.boolean(),
  /** Who counts as the resident assigned (`assigned_residents`): everyone assigned but an SST or a storekeeper. */
  assigned_residents: z.number().int().min(0),
  blockers: z.array(z.object({ id: z.string(), category: z.enum(VarianceReason) })),
  reports: z.array(z.object({ report_date: z.string() })),
})

/** The same, as a database without 20261202060000 and 080000 answers (`loadFieldStatus`'s fallback). */
const LegacyFieldStatusRowSchema = FieldStatusRowSchema.omit({ assigned_residents: true }).extend({
  project_assignments: z.array(z.object({ user_id: z.string() })),
})

/** Works first: a cap that cuts, cuts farms that already operate, never works. */
const FIELD_STATUS_ORDER = 'under_construction.desc,in_operation,code'

/**
 * The field side as a database without the safety and store migrations answers
 * it: everyone assigned counts as a resident, and any report as the last one —
 * what the schedule said before those roles existed. Only while code is deployed
 * ahead of 20261202060000–080000 (the deploy order puts the migrations first):
 * remove it, with its caller's fallback, once they are in production.
 */
async function loadLegacyFieldStatus(event: H3Event, date: string) {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: {
      select:
        'id,code,name,solarverso_id,site_codes,keeps_site_work,project_assignments(user_id),blockers(id,category),reports!reports_project_id_fkey(report_date)',
      active: 'eq.true',
      'project_assignments.ended_at': 'is.null',
      'blockers.status': `eq.${BlockerStatus.OPEN}`,
      'reports.report_date': `lte.${date}`,
      'reports.order': 'report_date.desc',
      'reports.limit': 1,
      order: FIELD_STATUS_ORDER,
      limit: MAX_PROJECTS,
    },
  })
  return z
    .array(LegacyFieldStatusRowSchema)
    .parse(rows)
    .map(({ project_assignments, ...row }) => ({ ...row, assigned_residents: project_assignments.length }))
}

/**
 * What the field side says of each active project the user may see, for
 * `/cronograma`: how many count as the resident assigned (everyone assigned but
 * an SST or a storekeeper, as it counted before those roles existed), its
 * open blockers (what stops the work: an SST's pending items of safety are
 * not), the last day a site report came up to `date` (an SST's or a
 * storekeeper's is not one), the codes of its terrain, and whether an admin
 * keeps it in works. A database the safety and store migrations have not
 * reached yet is read the way it was before them, and the fall back logged.
 */
export async function loadFieldStatus(event: H3Event, date: string): Promise<FieldStatus[]> {
  const answer = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: {
      // The hint names the one relation meant: blockers also join reports to projects.
      select:
        'id,code,name,solarverso_id,site_codes,keeps_site_work,assigned_residents,blockers(id,category),reports!reports_project_id_fkey(report_date)',
      active: 'eq.true',
      'blockers.status': `eq.${BlockerStatus.OPEN}`,
      'reports.report_type': `eq.${ReportType.SITE}`,
      'reports.report_date': `lte.${date}`,
      'reports.order': 'report_date.desc',
      'reports.limit': 1,
      order: FIELD_STATUS_ORDER,
      limit: MAX_PROJECTS,
    },
    tolerate: isMissingColumn,
  })

  let parsed: Array<z.infer<typeof FieldStatusRowSchema>>
  if (answer === null) {
    logger.error(
      'cronograma',
      new Error(
        'The schedule reads the field as before the SST and storekeeper roles: 20261202060000–080000 are not applied.',
      ),
    )
    parsed = await loadLegacyFieldStatus(event, date)
  } else {
    parsed = z.array(FieldStatusRowSchema).parse(answer)
  }
  logIfCapped(parsed, MAX_PROJECTS, 'The field status of the projects')

  return parsed.map((row) => ({
    projectId: row.id,
    code: row.code,
    name: row.name,
    solarversoId: row.solarverso_id,
    residents: row.assigned_residents,
    lastReportDate: row.reports[0]?.report_date ?? null,
    // What stops the work: an SST's pending items of safety are not (they have their place on the board).
    openBlockers: row.blockers.filter((blocker) => blocker.category !== VarianceReason.SAFETY_WORK).length,
    siteCodes: row.site_codes,
    keepsSiteWork: row.keeps_site_work,
  }))
}

// ─── Location ────────────────────────────────────────────────────────────────

/** Saves the positions the phone recorded; the database keeps the caller's own and ignores repeats. */
export async function saveLocationPings(event: H3Event, pings: LocationPing[]): Promise<number> {
  const saved = await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_LOCATION_PINGS, {
    method: 'POST',
    body: { p_pings: pings },
  })
  return z.number().parse(saved)
}

// ─── Reportes a tiempo ───────────────────────────────────────────────────────
// One person's month, read with her own token: her assignments and her reports, which the policies
// let her read wherever she reported from (`reports_select`: the author's own). A project she left
// more than 15 days ago is no longer hers to read: it comes back as null, and counts as no real one.

const ProjectKindSchema = z.object({ is_test: z.boolean() }).nullable()

const MonthAssignmentRowSchema = z.object({
  assigned_at: z.string(),
  ended_at: z.string().nullable(),
  project: ProjectKindSchema,
})

const MonthReportRowSchema = z.object({
  id: z.string(),
  report_date: z.string(),
  moment: z.enum(ReportMoment),
  report_type: ReportTypeColumn,
  extracted_at: z.string().nullable(),
  resident_text: z.string().nullable(),
  extraction_failed: z.boolean(),
  project: ProjectKindSchema,
})

const NoteTranscriptRowSchema = z.object({
  report_id: z.string(),
  transcript: z.string().nullable(),
})

/** A person changes project a few times a year at most; a guard, not a page. */
const MAX_MONTH_ASSIGNMENTS = 50
/** A month of one person's reports, at most `MAX_REPORTS_PER_DAY` a day; a guard, not a page. */
const MAX_MONTH_REPORTS = 31 * MAX_REPORTS_PER_DAY
/** The voice notes of the few reports whose review could not be done; a guard, not a page. */
const MAX_MONTH_NOTES = 1000

function isRealProject(project: z.infer<typeof ProjectKindSchema>): boolean {
  return project !== null && !project.is_test
}

/** Where a day begins in Bogotá, as a filter on an instant reads it. */
function startOfDay(day: string): string {
  return `${day}T00:00:00${APP_UTC_OFFSET}`
}

/** The assignments of her accounts that touch `month` (`YYYY-MM`): from when to when, and whether on a real project. */
export async function listMyMonthAssignments(
  event: H3Event,
  accountIds: string[],
  month: string,
): Promise<AssignedSpan[]> {
  if (accountIds.length === 0) return []
  const { first, next } = monthRange(month)
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECT_ASSIGNMENTS, {
    query: {
      select: 'assigned_at,ended_at,project:projects(is_test)',
      user_id: `in.(${accountIds.join(',')})`,
      assigned_at: `lt.${startOfDay(next)}`,
      // Quoted: the instant's colons are reserved inside a logic tree.
      or: `(ended_at.is.null,ended_at.gte."${startOfDay(first)}")`,
      order: 'assigned_at',
      limit: MAX_MONTH_ASSIGNMENTS,
    },
  })
  const parsed = z.array(MonthAssignmentRowSchema).parse(rows)
  logIfCapped(parsed, MAX_MONTH_ASSIGNMENTS, `Assignments of one person in ${month}`)
  return parsed.map((row) => ({
    from: row.assigned_at,
    until: row.ended_at,
    realProject: isRealProject(row.project),
  }))
}

/**
 * The reports of `month` (`YYYY-MM`) written from any of `accountIds` — hers —, by the day and the moment the
 * server filed each one under — the capture's, not the arrival's — and
 * whether it was heard (`wasHeard`). Asking only for hers is what makes them
 * hers: the policies would also let her read her colleagues'. The voice notes
 * are read only for the reports that hang on them (`hangsOnTranscripts`): a
 * review that could not be done, a few a month at most.
 */
export async function listMyMonthReports(
  event: H3Event,
  accountIds: string[],
  month: string,
): Promise<MonthReport[]> {
  if (accountIds.length === 0) return []
  const { first, last } = monthRange(month)
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.REPORTS, {
    query: {
      select:
        'id,report_date,moment,report_type,extracted_at,resident_text,extraction_failed,project:projects(is_test)',
      author_id: `in.(${accountIds.join(',')})`,
      and: `(report_date.gte.${first},report_date.lte.${last})`,
      order: 'captured_at',
      limit: MAX_MONTH_REPORTS,
    },
  })
  const reports = z.array(MonthReportRowSchema).parse(rows)
  logIfCapped(reports, MAX_MONTH_REPORTS, `Reports of one person in ${month}`)

  const evidenceOf = (row: z.infer<typeof MonthReportRowSchema>) => ({
    extractedAt: row.extracted_at,
    residentText: row.resident_text,
    extractionFailed: row.extraction_failed,
  })
  const hanging = reports.filter((row) => hangsOnTranscripts(evidenceOf(row)))
  const transcripts = new Map<string, string[]>()
  if (hanging.length > 0) {
    const notes = await supabaseRequest(event, SupabaseApi.REST, Table.REPORT_MEDIA, {
      query: {
        select: 'report_id,transcript',
        kind: `eq.${MediaKind.AUDIO}`,
        report_id: `in.(${hanging.map((row) => row.id).join(',')})`,
        order: 'created_at',
        limit: MAX_MONTH_NOTES,
      },
    })
    const parsed = z.array(NoteTranscriptRowSchema).parse(notes)
    logIfCapped(
      parsed,
      MAX_MONTH_NOTES,
      `Voice notes of one person's unreviewed reports in ${month}`,
    )
    for (const note of parsed) {
      if (note.transcript === null) continue
      transcripts.set(note.report_id, [...(transcripts.get(note.report_id) ?? []), note.transcript])
    }
  }

  return reports.map((row) => ({
    date: row.report_date,
    moment: row.moment,
    type: row.report_type,
    realProject: isRealProject(row.project),
    heard: wasHeard({ ...evidenceOf(row), transcripts: transcripts.get(row.id) ?? [] }),
  }))
}

// ─── The weekly table ────────────────────────────────────────────────────────

const ComplianceRowSchema = z.object({
  user_id: z.string(),
  full_name: z.string(),
  project_code: z.string(),
  covered: z.number().int().min(0).max(WEEKLY_POSSIBLE),
  possible: z.number().int().min(0).max(WEEKLY_POSSIBLE),
  streak: z.number().int().min(0),
  today_moments: z.array(z.enum(ReportMoment)),
})

/** A few dozen people; this is a guard, not a page size. */
const MAX_COMPLIANCE_ROWS = 500

/**
 * Each person with a project in force, for the week of `date` up to that day:
 * the moments they covered out of the ones that were theirs, their streak of
 * full days and today's moments. Names and counts only — the database answers
 * whoever has a role in the app.
 */
export async function loadWeeklyCompliance(event: H3Event, date: string): Promise<ComplianceRow[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.WEEKLY_COMPLIANCE, {
    method: 'POST',
    query: { limit: MAX_COMPLIANCE_ROWS },
    body: { p_date: date },
  })

  return z
    .array(ComplianceRowSchema)
    .parse(rows)
    .map((row) => ({
      userId: row.user_id,
      fullName: row.full_name,
      projectCode: row.project_code,
      covered: row.covered,
      possible: row.possible,
      streak: row.streak,
      todayMoments: row.today_moments,
    }))
}

// ─── Solarverso, copied once a day ───────────────────────────────────────────

const SyncResultRowSchema = z.object({ updated: z.number(), added: z.number() })

/**
 * Hands the database what Solarverso says, once a day. It matches each project
 * to one the app has (by Solarverso id, thread, then code), updates what
 * Solarverso owns, adds the ones under construction, and removes nothing. Only
 * an admin's token, or the robot's (`token`), gets an answer.
 */
export async function applySolarversoSync(
  event: H3Event,
  projects: SolarversoSyncItem[],
  token?: string,
): Promise<{ updated: number; added: number }> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.APPLY_SOLARVERSO_SYNC, {
    method: 'POST',
    accessToken: token,
    body: { p_projects: projects },
  })
  const [result] = z.tuple([SyncResultRowSchema]).parse(rows)
  return { updated: result.updated, added: result.added }
}

/**
 * Tells the database which of Solarverso's projects already operate, right
 * after the copy: it flags the ones it has and adds the new ones. Nothing
 * a resident chooses or is reminded of changes. Same rules as the copy: an
 * admin's token, or the robot's (`token`).
 */
export async function applyOperatingFarms(
  event: H3Event,
  farms: OperatingFarmItem[],
  token?: string,
): Promise<{ updated: number; added: number }> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.APPLY_OPERATING_FARMS, {
    method: 'POST',
    accessToken: token,
    body: { p_farms: farms },
  })
  const [result] = z.tuple([SyncResultRowSchema]).parse(rows)
  return { updated: result.updated, added: result.added }
}

/**
 * The projects of Solarverso worth asking the report of: under construction and with someone assigned, the one with
 * the oldest report first, each with how many activities its report has. Only an admin's token, or the robot's
 * (`token`), gets an answer.
 */
export async function listSolarversoReportTargets(
  event: H3Event,
  token?: string,
): Promise<SolarversoReportTarget[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.SOLARVERSO_REPORT_TARGETS, {
    method: 'POST',
    accessToken: token,
    body: {},
  })
  return z
    .array(z.object({ solarverso_id: z.number(), previous_activities: z.number() }))
    .parse(rows)
    .map((row) => ({ solarversoId: row.solarverso_id, previousActivities: row.previous_activities }))
}

/**
 * Hands the database the reports read, each to its obra, with the day they were read. A report not sent leaves the
 * obra's previous one as it was. Same rules as the copy: an admin's token, or the robot's (`token`).
 */
export async function applySolarversoReports(
  event: H3Event,
  reports: Array<{ solarversoId: number; report: SolarversoReport }>,
  token?: string,
): Promise<number> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.APPLY_SOLARVERSO_REPORTS, {
    method: 'POST',
    accessToken: token,
    body: { p_reports: reports },
  })
  const [result] = z.tuple([z.object({ updated: z.number() })]).parse(rows)
  return result.updated
}

const OperatingFarmRowSchema = z.object({ id: z.string(), code: z.string() })

async function loadOperatingFarmRows(event: H3Event) {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: {
      select: 'id,code',
      in_operation: 'eq.true',
      under_construction: 'eq.false',
      limit: MAX_PROJECTS,
    },
  })

  const parsed = z.array(OperatingFarmRowSchema).parse(rows)
  logIfCapped(parsed, MAX_PROJECTS, 'The farms in operation')
  return parsed
}

/** The projects that operate and are not under construction: farms, not works. */
export async function listOperatingFarmIds(event: H3Event): Promise<ReadonlySet<string>> {
  return new Set((await loadOperatingFarmRows(event)).map((row) => row.id))
}

/** The same farms, by code: a terrain on the board is named by codes. */
export async function listOperatingFarmCodes(event: H3Event): Promise<ReadonlySet<string>> {
  return new Set((await loadOperatingFarmRows(event)).map((row) => row.code))
}

const NullableText = z.string().nullable()
const NullableNumber = z.number().nullable()

/** What `solarverso_snapshot` holds: a `SolarversoProject`, as the parser reduced it. */
const SnapshotSchema = z.object({
  id: z.number(),
  name: z.string(),
  code: z.string(),
  discordThreadId: NullableText,
  site: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
  state: NullableText,
  phase: NullableText,
  progress: NullableNumber,
  fpoSchedule: NullableText,
  fpoContract: NullableText,
  contractDelayDays: NullableNumber,
  nextMilestone: z
    .object({
      name: z.string(),
      progress: NullableNumber,
      expectedProgress: NullableNumber,
      plannedEnd: NullableText,
      projectedEnd: NullableText.optional(),
      isDelayed: z.boolean(),
    })
    .nullable(),
  supplies: z.array(
    z.object({ product: z.string(), state: NullableText, arrivalDate: NullableText }),
  ),
  pendingProcedures: z.array(z.string()),
}) satisfies z.ZodType<SolarversoProject>

const SnapshotRowSchema = z.object({
  solarverso_id: z.number(),
  solarverso_snapshot: z.unknown(),
  solarverso_synced_at: z.string(),
})

type SnapshotRow = z.infer<typeof SnapshotRowSchema>

/**
 * The rows the newest read reached. A read stamps every project it touches with
 * one date, so a project Solarverso stopped returning keeps an older date and
 * is left out: its snapshot is stale, and the page dates the copy by the newest.
 */
export function rowsOfLastRead(rows: readonly SnapshotRow[]): SnapshotRow[] {
  const newest = rows.reduce<string | null>(
    (latest, row) =>
      latest === null || row.solarverso_synced_at > latest ? row.solarverso_synced_at : latest,
    null,
  )
  return rows.filter((row) => row.solarverso_synced_at === newest)
}

/**
 * What the last daily read left in the database, by Solarverso id, and when.
 * A snapshot that no longer fits is dropped and logged: one odd row must not
 * hide the rest. Projects the last read did not reach are left out.
 */
export async function loadSolarversoSnapshots(
  event: H3Event,
): Promise<{ projects: Map<number, SolarversoProject>; syncedAt: string | null }> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: {
      select: 'solarverso_id,solarverso_snapshot,solarverso_synced_at',
      solarverso_id: 'not.is.null',
      solarverso_snapshot: 'not.is.null',
      // Works before farms inside one read: a cap that cuts never cuts works.
      order: 'solarverso_synced_at.desc,under_construction.desc,in_operation',
      limit: MAX_PROJECTS,
    },
  })

  const parsedRows = z.array(SnapshotRowSchema).parse(rows)
  logIfCapped(parsedRows, MAX_PROJECTS, 'The Solarverso snapshots')
  const lastRead = rowsOfLastRead(parsedRows)
  const projects = new Map<number, SolarversoProject>()
  for (const row of lastRead) {
    const snapshot = SnapshotSchema.safeParse(row.solarverso_snapshot)
    if (snapshot.success) projects.set(row.solarverso_id, snapshot.data)
    else logger.error('solarverso', snapshot.error)
  }
  return { projects, syncedAt: lastRead[0]?.solarverso_synced_at ?? null }
}

const SCHEDULE_COLUMNS = 'id,solarverso_snapshot,solarverso_synced_at'
const REPORT_COLUMNS = 'solarverso_report,solarverso_report_at'

/** The first answer without the report columns is logged; module state is fine here: it holds no user's data. */
let reportColumnsMissingLogged = false

const ProjectScheduleRowSchema = z.object({
  id: z.string(),
  solarverso_snapshot: z.unknown(),
  solarverso_synced_at: z.string().nullable(),
  // Absent when the migration that adds them is not applied yet.
  solarverso_report: z.unknown().optional(),
  solarverso_report_at: z.string().nullable().optional(),
})

/** What `solarverso_report` holds: a `SolarversoReport`, as the parser reduced it. */
const ReportSchema = z.object({
  plannedOperationDate: NullableText,
  progress: NullableNumber,
  activities: z.array(z.object({ name: z.string(), edt: z.string(), progress: z.number() })),
  supplies: z.array(z.object({ name: z.string(), text: z.string() })),
}) satisfies z.ZodType<SolarversoReport>

/**
 * How one obra stands against its schedule, from the copy of Solarverso the daily job left on its row, with the day
 * that copy was read: never a call to Solarverso. Read with the caller's rights, so an obra she does not follow
 * comes back as no row, and that is null here: «not yours» and «not there» are the same answer. An obra without a
 * copy yet answers an empty schedule. A copy that no longer fits is dropped and logged, as an empty one.
 */
export async function loadProjectSchedule(
  event: H3Event,
  projectId: string,
): Promise<ProjectSchedule | null> {
  const query = { id: `eq.${projectId}`, limit: 1 }
  // Code deployed before its migration answers with the milestone alone, and says so once.
  let answer = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: { select: `${SCHEDULE_COLUMNS},${REPORT_COLUMNS}`, ...query },
    tolerate: isMissingColumn,
  })
  if (answer === null) {
    if (!reportColumnsMissingLogged) {
      reportColumnsMissingLogged = true
      logger.error(
        'cronograma',
        new Error('The schedule reads without the project report: 20261203030000_solarverso_report is not applied.'),
      )
    }
    answer = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
      query: { select: SCHEDULE_COLUMNS, ...query },
    })
  }
  const rows = z.array(ProjectScheduleRowSchema).parse(answer)
  const row = rows[0]
  if (!row) return null

  const snapshot = SnapshotSchema.safeParse(row.solarverso_snapshot)
  if (!snapshot.success && row.solarverso_snapshot !== null) logger.error('solarverso', snapshot.error)
  const report = ReportSchema.safeParse(row.solarverso_report)
  if (!report.success && row.solarverso_report != null) logger.error('solarverso', report.error)

  return scheduleOf(
    row.id,
    snapshot.success ? snapshot.data : null,
    snapshot.success ? row.solarverso_synced_at : null,
    report.success && typeof row.solarverso_report_at === 'string'
      ? { report: report.data, readAt: row.solarverso_report_at }
      : null,
  )
}

// ─── Reminders on the phone ──────────────────────────────────────────────────
// Endpoints and keys travel only in request bodies, never in a URL: a URL ends
// up in logs, and an endpoint with its keys is enough to reach that phone.

/** Saves this browser's subscription for the signed-in user. Saving it again changes nothing. */
export async function savePushSubscription(
  event: H3Event,
  subscription: PushTarget,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Table.PUSH_SUBSCRIPTIONS, {
    method: 'POST',
    query: { on_conflict: 'endpoint' },
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: {
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
  })
}

/** Deletes one of the signed-in user's own subscriptions; anyone else's is left alone. */
export async function deletePushSubscription(event: H3Event, endpoint: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.DELETE_PUSH_SUBSCRIPTION, {
    method: 'POST',
    body: { p_endpoint: endpoint },
  })
}

/**
 * Puts the subscription a browser renewed on its own in place of the old one —
 * only if the old one was the signed-in user's: the session that sends it may
 * belong to someone who never turned reminders on in that phone.
 */
export async function replacePushSubscription(
  event: H3Event,
  oldEndpoint: string,
  subscription: PushTarget,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.REPLACE_PUSH_SUBSCRIPTION, {
    method: 'POST',
    body: {
      p_old_endpoint: oldEndpoint,
      p_endpoint: subscription.endpoint,
      p_p256dh: subscription.keys.p256dh,
      p_auth: subscription.keys.auth,
    },
  })
}

const PendingReminderRowSchema = z.object({
  user_id: z.string(),
  first_name: z.string(),
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
})

const PendingMomentReminderRowSchema = PendingReminderRowSchema.extend({
  project_code: z.string(),
  project_name: z.string(),
})

type PendingReminderDbRow = z.infer<typeof PendingReminderRowSchema>

function toPendingReminder(row: PendingReminderDbRow): PendingReminderRow {
  return {
    userId: row.user_id,
    firstName: row.first_name,
    subscription: { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
  }
}

/** A few dozen people, a phone or two each; a guard, not a page size. */
const MAX_PENDING_REMINDERS = 2_000

/**
 * Who to remind of `moment`'s report on `date`, one row per phone. Only the
 * robot's `token` gets an answer: the database refuses anyone else.
 */
export async function pendingMomentReminders(
  event: H3Event,
  token: string,
  date: string,
  moment: ReportMoment,
): Promise<PendingMomentReminderRow[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.PENDING_MOMENT_REMINDERS, {
    method: 'POST',
    accessToken: token,
    query: { limit: MAX_PENDING_REMINDERS },
    body: { p_date: date, p_moment: moment },
  })

  return z
    .array(PendingMomentReminderRowSchema)
    .parse(rows)
    .map((row) => ({
      ...toPendingReminder(row),
      project: { code: row.project_code, name: row.project_name },
    }))
}

/**
 * Who to remind of the office report on `date`, one row per phone. Only the
 * robot's `token` gets an answer.
 */
export async function pendingOfficeReminders(
  event: H3Event,
  token: string,
  date: string,
): Promise<PendingReminderRow[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.PENDING_OFFICE_REMINDERS, {
    method: 'POST',
    accessToken: token,
    query: { limit: MAX_PENDING_REMINDERS },
    body: { p_date: date },
  })

  return z.array(PendingReminderRowSchema).parse(rows).map(toPendingReminder)
}

const ClaimedRowSchema = z.object({ user_id: z.string() })

/**
 * Claims the reminder of `slot` on `date` for these people, before it is sent,
 * and returns those actually claimed: anyone another run of the job got first
 * is left out, so nobody is reminded twice.
 */
export async function claimReminderSlots(
  event: H3Event,
  token: string,
  date: string,
  slot: ReminderSlot,
  userIds: string[],
): Promise<string[]> {
  // No limit: everyone claimed must come back, or they would be claimed and never reminded.
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.CLAIM_REMINDER_SLOTS, {
    method: 'POST',
    accessToken: token,
    body: { p_date: date, p_slot: slot, p_user_ids: userIds },
  })
  return z
    .array(ClaimedRowSchema)
    .parse(rows)
    .map((row) => row.user_id)
}

/** Gives back the claim of people no push reached, so a later run tries them again. */
export async function releaseReminderSlots(
  event: H3Event,
  token: string,
  date: string,
  slot: ReminderSlot,
  userIds: string[],
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RELEASE_REMINDER_SLOTS, {
    method: 'POST',
    accessToken: token,
    body: { p_date: date, p_slot: slot, p_user_ids: userIds },
  })
}

/**
 * Removes a subscription the push service says is gone for good. With the
 * reminders robot's `token`; without one, with the session of whoever sent a
 * notice to that phone's owner — the database allows nobody else.
 */
export async function forgetPushSubscription(
  event: H3Event,
  endpoint: string,
  token?: string,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.FORGET_PUSH_SUBSCRIPTION, {
    method: 'POST',
    accessToken: token,
    body: { p_endpoint: endpoint },
  })
}
