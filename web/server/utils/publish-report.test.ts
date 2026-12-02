import type { H3Event } from 'h3'
import type { DayMessage } from '~/features/reports/discord-message'
import type * as Discord from '~~/server/utils/discord'
import type * as ReportMedia from '~~/server/utils/report-media'
import type * as ReportReview from '~~/server/utils/report-review'
import type * as Repository from '~~/server/utils/reports-repository'
import { createFetch } from 'ofetch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { MediaKind, ReportMoment, ReportType, SiteStatus } from '~/features/reports/types'
import { apiError } from '~~/server/utils/api-error'
import { DiscordEdit, messageNonce } from '~~/server/utils/discord'
import { PublishOutcome, publishReport } from '~~/server/utils/publish-report'

type DayReport = DayMessage['reports'][number]

// How a project's day reaches its Discord thread: one text message per project
// and day, edited as each report arrives, and each report's files below it —
// and, for a project on a terrain shared with others, the same in the thread of
// each of them. Discord is a stand-in that does what the real one does with a
// nonce it has already seen — it creates nothing and answers with the message it
// has, as it is now — and the database is a stand-in that keeps what is recorded.

const repository = vi.hoisted(() => ({
  findPublishableReport: vi.fn<typeof Repository.findPublishableReport>(),
  findDayReports: vi.fn<typeof Repository.findDayReports>(),
  loadProjectDay: vi.fn<typeof Repository.loadProjectDay>(),
  recordDayMessage: vi.fn<typeof Repository.recordDayMessage>(),
  recordSiteDayMessage: vi.fn<typeof Repository.recordSiteDayMessage>(),
  recordMediaPosts: vi.fn<typeof Repository.recordMediaPosts>(),
  markMediaPublished: vi.fn<typeof Repository.markMediaPublished>(),
  markReportPublished: vi.fn<typeof Repository.markReportPublished>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const discord = vi.hoisted(() => ({
  postToThread: vi.fn<typeof Discord.postToThread>(),
  editMessage: vi.fn<typeof Discord.editMessage>(),
  deleteMessage: vi.fn<typeof Discord.deleteMessage>(),
  isDiscordConfigured: vi.fn<typeof Discord.isDiscordConfigured>(),
}))
vi.mock('~~/server/utils/discord', async (importOriginal) => ({
  ...(await importOriginal<typeof Discord>()),
  ...discord,
}))
/** The real Discord client, for a post Discord refuses: it throws exactly what it throws in production. */
const realDiscord = await vi.importActual<typeof Discord>('~~/server/utils/discord')

// Each file is downloaded as its own id, so the stand-in Discord can tell which file it got.
vi.mock('~~/server/utils/report-media', () => ({
  createDownloader: (() => async (media) =>
    new Blob([media.id])) satisfies typeof ReportMedia.createDownloader,
}))

const { ensureExtracted } = vi.hoisted(() => ({
  ensureExtracted: vi.fn<typeof ReportReview.ensureExtracted>(),
}))
vi.mock('~~/server/utils/report-review', () => ({ ensureExtracted }))

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const ANA = '5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const BETO = '6e3d2c1b-0a9f-4b8c-9d7e-6f5a4b3c2d1e'
const PROJECT_ID = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const THREAD_ID = '1300000000000000001'
const DAY = '2026-11-30'
const DAY_KEY = `day:${PROJECT_ID}:${DAY}`

/** The other two minigranjas of Magangué Occidente's terrain. */
const PROJECT_55 = '3c4d5e6f-7081-4923-8b4c-5d6e7f809102'
const PROJECT_56 = '4d5e6f70-8192-4a34-9c5d-6e7f8091a213'
const THREAD_55 = '1300000000000000055'
const THREAD_56 = '1300000000000000056'
const SITE_55 = {
  projectId: PROJECT_55,
  code: '0055',
  name: 'Magangué Occidente 2',
  threadId: THREAD_55,
}
const SITE_56 = {
  projectId: PROJECT_56,
  code: '0056',
  name: 'Magangué Occidente 3',
  threadId: THREAD_56,
}

const event = { context: {} } as H3Event

// ─── The stand-in database ───────────────────────────────────────────────────

interface Stored {
  report: Repository.PublishableReport
  day: DayReport
}

interface SiteProject {
  projectId: string
  code: string
  name: string
  threadId: string | null
}

let reports: Stored[]
/** Magangué Occidente's own thread, as it is now. */
let threadId: string | null
/** The other projects of its terrain: none for a project alone. */
let siblings: SiteProject[]
/** The message of the day recorded for each project. */
let dayMessageIds: Map<string, string>

/** The message of the day recorded for a project; null when none is. */
const recorded = (projectId = PROJECT_ID) => dayMessageIds.get(projectId) ?? null

function site(): SiteProject[] {
  const own = { projectId: PROJECT_ID, code: '0054', name: 'Magangué Occidente', threadId }
  return [own, ...siblings].sort((a, b) => a.code.localeCompare(b.code))
}

const NAMES: Record<string, string> = { [ANA]: 'Ana Residente', [BETO]: 'Beto Díaz' }

function photo(id: string): Repository.StoredMedia {
  return {
    id,
    kind: MediaKind.PHOTO,
    storagePath: `${PROJECT_ID}/report/${id}.jpg`,
    mime: 'image/jpeg',
    discordMessageId: null,
    transcript: null,
    posts: [],
  }
}

function audio(id: string): Repository.StoredMedia {
  return {
    ...photo(id),
    kind: MediaKind.AUDIO,
    storagePath: `${PROJECT_ID}/report/${id}.webm`,
    mime: 'audio/webm',
  }
}

const photos = (count: number, from = 1) =>
  Array.from({ length: count }, (_, index) => photo(`p${from + index}`))

/** A report saved that day, the way `submit_report` and a review left it: on Magangué Occidente, unless said. */
function save(
  id: string,
  authorId: string,
  moment: ReportMoment,
  capturedAt: string,
  media: Repository.StoredMedia[] = [],
  day: Partial<DayReport> = {},
  projectId = PROJECT_ID,
): void {
  reports.push({
    report: {
      id,
      projectId,
      projectName: '0054 Magangué Occidente',
      authorId,
      authorName: NAMES[authorId] ?? 'Sin nombre',
      reportDate: DAY,
      reportType: ReportType.SITE,
      moment,
      capturedAt,
      discordMessageId: null,
      residentText: null,
      extractedAt: '2026-11-30T12:00:00.000Z',
      reviewCount: 1,
      extractionFailed: false,
      activities: [],
      crew: [],
      media,
    },
    day: {
      type: ReportType.SITE,
      moment,
      authorName: NAMES[authorId] ?? 'Sin nombre',
      capturedAt,
      siteStatus: SiteStatus.ON_SITE,
      siteDistanceM: 30,
      activities: [],
      problems: [],
      achievements: [`Logro de ${id}`],
      crew: [],
      absences: [],
      overtime: [],
      notes: null,
      transcripts: [],
      residentText: null,
      voiceNotes: 1,
      safetyTopic: null,
      talkAttendees: null,
      safetyObservations: [],
      ...day,
    },
  })
}

/** Something new reaches a saved report: a voice note, its transcript, a review. */
function change(id: string, day: Partial<DayReport>): void {
  const found = reports.find((item) => item.report.id === id)
  if (!found) throw new Error(`no report ${id}`)
  found.day = { ...found.day, ...day }
}

/** What happens to the day just before each next read of it, one per read. */
let beforeRead: Array<() => void | Promise<void>>

function stored(id: string): Repository.PublishableReport {
  const found = reports.find((item) => item.report.id === id)
  if (!found) throw new Error(`no report ${id}`)
  return found.report
}

/** As the database answers: a copy of what it holds now, which later writes do not change. */
const answered = (report: Repository.PublishableReport): Repository.PublishableReport => ({
  ...report,
  media: report.media.map((media) => ({ ...media, posts: [...media.posts] })),
})

// ─── The stand-in Discord ────────────────────────────────────────────────────

interface Posted {
  id: string
  threadId: string
  content: string
  files: string[]
  edits: number
  deleted: boolean
}
let thread: Posted[]
/** Every call to Discord, in order: what reaches a thread, as it was sent. */
let log: unknown[][]
let seenNonces: Map<string, string>
/** Off: two posts with one nonce both create a message, as when they land minutes apart. */
let dedupe: boolean
/** How the next post fails: before Discord gets it, or after it created the message. */
let failures: Array<'before' | 'after' | null>
/** Archived threads: Discord refuses edits in one until a new message brings it back. */
let archived: Set<string>
/** How Discord refuses a post: the status, and the body it answers with. */
interface Refusal {
  status: number
  body: unknown
}
/** A thread the bot was never let into, or one that no longer exists: Discord says so. */
const MISSING_ACCESS: Refusal = { status: 403, body: { message: 'Missing Access', code: 50001 } }
const UNKNOWN_CHANNEL: Refusal = { status: 404, body: { message: 'Unknown Channel', code: 10003 } }
/** A 403 that is not Discord's word for it: from something in front of it. */
const BARE_FORBIDDEN: Refusal = { status: 403, body: 'Forbidden' }
const DISCORD_DOWN: Refusal = { status: 500, body: { message: 'Internal Server Error' } }
/** Threads Discord refuses every post to, and how. */
let refusals: Map<string, Refusal>
/** Reports the database no longer takes in the other projects of their terrain (past their days). */
let refusedInSiblings: Set<string>
/** Runs as a post reaches a thread, before Discord takes it. */
let onPost: ((threadId: string) => void) | null

interface Gate {
  reached: () => void
  release: Promise<void>
}
/** Holds the next edit (or the next post of the day) until released. */
let editGate: Gate | null
let dayPostGate: Gate | null

function gate(): { gate: Gate; reached: Promise<void>; release: () => void } {
  let reached!: () => void
  let release!: () => void
  const reachedPromise = new Promise<void>((resolve) => (reached = resolve))
  const releasePromise = new Promise<void>((resolve) => (release = resolve))
  return { gate: { reached, release: releasePromise }, reached: reachedPromise, release }
}

/** What a thread shows now; every thread, when none is named. */
const live = (inThread?: string) =>
  thread.filter(
    (message) => !message.deleted && (inThread === undefined || message.threadId === inThread),
  )
const dayMessages = (inThread?: string) =>
  live(inThread).filter((message) => message.files.length === 0)
const fileMessages = (inThread?: string) =>
  live(inThread).filter((message) => message.files.length > 0)

beforeEach(() => {
  vi.resetAllMocks()
  // 6:00 p. m. in Bogotá: all three moments of the day have begun.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T23:00:00.000Z'))

  reports = []
  threadId = THREAD_ID
  siblings = []
  dayMessageIds = new Map()
  thread = []
  log = []
  seenNonces = new Map()
  dedupe = true
  failures = []
  archived = new Set()
  refusals = new Map()
  refusedInSiblings = new Set()
  onPost = null
  beforeRead = []
  editGate = null
  dayPostGate = null

  repository.findPublishableReport.mockImplementation(async (_event, id) => {
    const found = reports.find((item) => item.report.id === id)
    return found ? answered(found.report) : null
  })
  repository.findDayReports.mockImplementation(async (_event, day) =>
    reports
      .filter(
        (item) => item.report.authorId === day.authorId && item.report.projectId === day.projectId,
      )
      .map((item) => answered(item.report))
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
  )
  // Every report of the terrain, whichever project it was filed in.
  repository.loadProjectDay.mockImplementation(async (_event, projectId) => {
    await beforeRead.shift()?.()
    const projects = site()
    const asked = projects.find((project) => project.projectId === projectId)
    if (!asked) throw new Error(`no project ${projectId}`)
    return {
      day: {
        projectCode: asked.code,
        projectName: asked.name,
        siteCodes: projects.map((project) => project.code),
        reportDate: DAY,
        reports: reports
          .map((item) => item.day)
          .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
      },
      site: projects.map((project) => ({ ...project, messageId: recorded(project.projectId) })),
    }
  })
  const record = (projectId: string, messageId: string, replace: boolean) => {
    if (replace || !dayMessageIds.has(projectId)) dayMessageIds.set(projectId, messageId)
    return recorded(projectId) ?? messageId
  }
  repository.recordDayMessage.mockImplementation(async (_event, reportId, messageId, replace) =>
    record(stored(reportId).projectId, messageId, replace),
  )
  // The database refuses a project of another terrain (42501), as the transport words it.
  const inTerrain = (projectId: string) => {
    if (!site().some((project) => project.projectId === projectId)) {
      throw apiError('FORBIDDEN', 'No tienes acceso a este proyecto.')
    }
  }
  const refuseOld = (reportId: string) => {
    if (refusedInSiblings.has(reportId))
      throw apiError('FORBIDDEN', 'No tienes acceso a este proyecto.')
  }
  repository.recordSiteDayMessage.mockImplementation(
    async (_event, reportId, projectId, messageId, replace) => {
      inTerrain(projectId)
      refuseOld(reportId)
      return record(projectId, messageId, replace)
    },
  )
  // The first record of a file in a project stays.
  repository.recordMediaPosts.mockImplementation(async (_event, mediaIds, projectId, messageId) => {
    inTerrain(projectId)
    for (const { report } of reports) {
      for (const media of report.media) {
        if (
          mediaIds.includes(media.id) &&
          !media.posts.some((post) => post.projectId === projectId)
        )
          media.posts.push({ projectId, messageId })
      }
    }
  })
  repository.markReportPublished.mockImplementation(async (_event, id, messageId) => {
    const report = stored(id)
    if (report.discordMessageId === null) report.discordMessageId = messageId
  })
  repository.markMediaPublished.mockImplementation(async (_event, mediaId, messageId) => {
    for (const { report } of reports) {
      for (const media of report.media) {
        if (media.id === mediaId && media.discordMessageId === null)
          media.discordMessageId = messageId
      }
    }
  })

  discord.isDiscordConfigured.mockReturnValue(true)
  ensureExtracted.mockResolvedValue(false)

  discord.postToThread.mockImplementation(async (_event, threadId, content, files, key) => {
    log.push(['post', threadId, key, content, files.map((file) => file.filename)])
    onPost?.(threadId)
    const refusal = refusals.get(threadId)
    if (refusal !== undefined) {
      vi.stubGlobal(
        '$fetch',
        createFetch({
          fetch: async () =>
            new Response(JSON.stringify(refusal.body), {
              status: refusal.status,
              headers: { 'content-type': 'application/json' },
            }),
        }),
      )
      return realDiscord.postToThread(_event, threadId, content, files, key)
    }
    const failure = failures.shift() ?? null
    if (failure === 'before') throw new Error('Discord is down')
    archived.delete(threadId)

    const nonce = messageNonce(key)
    const seen = dedupe ? thread.find((message) => message.id === seenNonces.get(nonce)) : undefined
    let message = seen
    if (!message) {
      message = {
        id: `m${thread.length + 1}`,
        threadId,
        content,
        files: await Promise.all(files.map((file) => file.data.text())),
        edits: 0,
        deleted: false,
      }
      thread.push(message)
      seenNonces.set(nonce, message.id)
    }
    if (files.length === 0 && dayPostGate) {
      const held = dayPostGate
      dayPostGate = null
      held.reached()
      await held.release
    }
    if (failure === 'after') throw new Error('The connection dropped after Discord posted it')
    return { id: message.id, content: message.content }
  })
  discord.editMessage.mockImplementation(async (_event, threadId, messageId, content) => {
    log.push(['edit', threadId, messageId, content])
    const held = editGate
    editGate = null
    if (held) {
      held.reached()
      await held.release
    }
    const message = live(threadId).find((item) => item.id === messageId)
    if (!message) return DiscordEdit.GONE
    if (archived.has(threadId)) return DiscordEdit.UNEDITABLE
    message.content = content
    message.edits += 1
    return DiscordEdit.EDITED
  })
  discord.deleteMessage.mockImplementation(async (_event, threadId, messageId) => {
    log.push(['delete', threadId, messageId])
    const message = thread.find((item) => item.id === messageId)
    if (message) message.deleted = true
  })
})

afterEach(() => {
  vi.useRealTimers()
})

/** Every file is posted once, in a message under its report, and marked with that message. */
function expectEveryFilePostedOnce(): void {
  const carriers = new Map<string, string[]>()
  for (const message of fileMessages()) {
    for (const file of message.files)
      carriers.set(file, [...(carriers.get(file) ?? []), message.id])
  }
  for (const { report } of reports) {
    for (const media of report.media) {
      expect(carriers.get(media.id)).toEqual([media.discordMessageId])
    }
  }
}

/** Every file is posted exactly once in each of these threads, and marked once it is in all of them. */
function expectEveryFileOnceIn(threads: string[]): void {
  for (const { report } of reports) {
    for (const media of report.media) {
      const carriers = threads.map((inThread) =>
        fileMessages(inThread).filter((message) => message.files.includes(media.id)),
      )
      expect(carriers.map((found) => found.length)).toEqual(threads.map(() => 1))
      expect(carriers.flat().map((message) => message.id)).toContain(media.discordMessageId)
    }
  }
}

describe('publishReport', () => {
  it('the first report of the day posts, the second edits the same message', async () => {
    // 11:52Z and 17:10Z: 6:52 a. m. and 12:10 p. m. in Bogotá.
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra')
    expect(recorded()).toBe(message?.id)
    expect(discord.postToThread).toHaveBeenCalledWith(
      event,
      THREAD_ID,
      expect.any(String),
      [],
      DAY_KEY,
    )
    expect(stored('r1').discordMessageId).toBe(message?.id)
    expect(fileMessages().map((item) => [item.content, item.files])).toEqual([
      ['📎 Mañana · 6:52 a. m. · Ana Residente', ['p1']],
    ])

    save('r2', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z', [photo('p2')])
    expect(await publishReport(event, 'r2', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages().map((item) => item.id)).toEqual([message?.id])
    expect(message?.edits).toBe(1)
    expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
    expect(message?.content).toContain('**Mediodía** · Ana Residente · 12:10 p. m.')
    expect(message?.content).toContain('**Tarde** · sin reporte')
    expect(fileMessages().map((item) => item.content)).toEqual([
      '📎 Mañana · 6:52 a. m. · Ana Residente',
      '📎 Mediodía · 12:10 p. m. · Ana Residente',
    ])
    expectEveryFilePostedOnce()
  })

  it("an SST's report goes to the same thread, as a block of its own, and its files under its label", async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    save('r2', BETO, ReportMoment.MORNING, '2026-11-30T12:10:00.000Z', [photo('p1')], {
      type: ReportType.SAFETY,
      safetyTopic: 'Trabajo en alturas',
    })
    const sst = reports.find((item) => item.report.id === 'r2')
    if (sst) sst.report.reportType = ReportType.SAFETY

    expect(await publishReport(event, 'r2', BETO)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra')
    expect(message?.content).toContain(
      '🦺 **Seguridad** · Beto Díaz · 7:10 a. m. · 📍 En obra\n**Charla**\n• Trabajo en alturas',
    )
    expect(fileMessages().map((item) => item.content)).toEqual([
      '📎 Seguridad · 7:10 a. m. · Beto Díaz',
    ])
  })

  it('a morning report publishes on its own', async () => {
    vi.setSystemTime(new Date('2026-11-30T12:30:00.000Z'))
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages().map((item) => item.content)).toEqual([
      [
        '**0054 · Magangué Occidente** — lunes 30 de noviembre',
        '',
        '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
        '**Qué se logró**',
        '• 🏆 Logro de r1',
      ].join('\n'),
    ])
    expect(fileMessages()).toEqual([])
  })

  it('a retry posts no file twice', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', photos(12))
    // The day goes out, then the first ten files; the answer for the last two never comes back.
    failures = [null, null, 'after']

    await expect(publishReport(event, 'r1', ANA)).rejects.toThrow()
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages()).toHaveLength(1)
    expect(fileMessages().map((item) => item.files.length)).toEqual([10, 2])
    expectEveryFilePostedOnce()
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.ALREADY_PUBLISHED)
    expect(thread).toHaveLength(3)
  })

  it('a day message whose answer was lost is recorded on the retry, not posted again', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    failures = ['after']

    await expect(publishReport(event, 'r1', ANA)).rejects.toThrow()
    expect(recorded()).toBeNull()
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(thread).toHaveLength(1)
    expect(recorded()).toBe(thread[0]?.id)
  })

  it('a deleted message is posted again and recorded', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    // Someone deleted the day's message in Discord.
    dayMessageIds.set(PROJECT_ID, 'm-borrado')

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(message?.content).toContain('**Mañana** · Ana Residente')
    expect(recorded()).toBe(message?.id)
    expect(repository.recordDayMessage).toHaveBeenLastCalledWith(event, 'r1', message?.id, true)
    expect(stored('r1').discordMessageId).toBe(message?.id)
  })

  it("two residents of one project share the day's message", async () => {
    // Ana's morning is already in the day's message.
    save('r0', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    await publishReport(event, 'r0', ANA)
    const [message] = dayMessages()

    // Beto's midday report reads the day before Ana's has even been saved, and
    // his edit is slow: it lands after hers.
    save('beto', BETO, ReportMoment.MIDDAY, '2026-11-30T17:05:00.000Z')
    const held = gate()
    editGate = held.gate
    const beto = publishReport(event, 'beto', BETO)
    await held.reached

    save('ana', ANA, ReportMoment.MIDDAY, '2026-11-30T17:20:00.000Z')
    expect(await publishReport(event, 'ana', ANA)).toBe(PublishOutcome.PUBLISHED)
    held.release()
    expect(await beto).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages().map((item) => item.id)).toEqual([message?.id])
    expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
    expect(message?.content).toContain('**Mediodía** · Beto Díaz · 12:05 p. m.')
    expect(message?.content).toContain('**Mediodía** · Ana Residente · 12:20 p. m.')
  })

  it('a day that keeps changing through every read ends in an error, and the retry publishes it', async () => {
    save('r0', BETO, ReportMoment.MORNING, '2026-11-30T12:00:00.000Z')
    save('ana', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z', [photo('p1')])
    // Beto's report changes before every read of this publish: after its last write too.
    let changes = 0
    beforeRead = Array.from({ length: 4 }, () => () => {
      changes += 1
      change('r0', { achievements: [`Cambio ${changes}`] })
    })

    await expect(publishReport(event, 'ana', ANA)).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })
    expect(stored('ana').discordMessageId).toBeNull()
    expect(fileMessages()).toEqual([])

    // The phone tries again once things are quiet: nothing is posted twice.
    expect(await publishReport(event, 'ana', ANA)).toBe(PublishOutcome.PUBLISHED)
    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(message?.content).toContain('🏆 Cambio 4')
    expect(stored('ana').discordMessageId).toBe(message?.id)
    expectEveryFilePostedOnce()
  })

  it("a slow last write is checked too: the day's message ends with every report as reviewed", async () => {
    save('r0', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    await publishReport(event, 'r0', ANA)
    const [message] = dayMessages()

    save('beto', BETO, ReportMoment.MIDDAY, '2026-11-30T17:05:00.000Z', [], {
      achievements: [],
      voiceNotes: 0,
    })
    save('ana', ANA, ReportMoment.MIDDAY, '2026-11-30T17:20:00.000Z', [photo('p1')])
    const held = gate()
    beforeRead = [
      () => {},
      // Beto's voice note arrives, then its transcript; Ana's third write is slow.
      () => change('beto', { voiceNotes: 1 }),
      () => {
        change('beto', { transcripts: ['hincado terminado'] })
        editGate = held.gate
      },
    ]
    const ana = publishReport(event, 'ana', ANA)
    await held.reached

    // Beto's review lands, and his own publish writes the reviewed day and checks it.
    change('beto', { achievements: ['Hincado de MG2 terminado'] })
    expect(await publishReport(event, 'beto', BETO)).toBe(PublishOutcome.PUBLISHED)
    held.release()

    // Ana's write landed last, with Beto's raw transcript: her publish does not count as done.
    await expect(ana).rejects.toMatchObject({ data: { status: 'SERVER_ERROR' } })
    expect(message?.content).toContain('🎙️ hincado terminado')
    expect(stored('ana').discordMessageId).toBeNull()

    expect(await publishReport(event, 'ana', ANA)).toBe(PublishOutcome.PUBLISHED)
    expect(dayMessages().map((item) => item.id)).toEqual([message?.id])
    expect(message?.content).toContain('**Mediodía** · Beto Díaz · 12:05 p. m. · 📍 En obra\n')
    expect(message?.content).toContain('• 🏆 Hincado de MG2 terminado')
    expect(message?.content).not.toContain('🎙️')
    expect(message?.content).toContain('**Mediodía** · Ana Residente · 12:20 p. m.')
    expectEveryFilePostedOnce()
  })

  it('an archived thread gets a fresh day message', async () => {
    save('r0', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    await publishReport(event, 'r0', ANA)
    const [old] = dayMessages()

    // The thread went quiet and Discord archived it: the old message can no longer be edited.
    archived.add(THREAD_ID)
    save('r1', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z')
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    const fresh = dayMessages().find((item) => item.id !== old?.id)
    // The old one stays in the thread, as it was.
    expect(dayMessages().map((item) => item.id)).toEqual([old?.id, fresh?.id])
    expect(old?.content).not.toContain('Mediodía** · Ana')
    expect(fresh?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
    expect(fresh?.content).toContain('**Mediodía** · Ana Residente · 12:10 p. m.')
    expect(recorded()).toBe(fresh?.id)
    expect(repository.recordDayMessage).toHaveBeenLastCalledWith(event, 'r1', fresh?.id, true)
    expect(stored('r1').discordMessageId).toBe(fresh?.id)
    expect(archived.has(THREAD_ID)).toBe(false)
  })

  it('a message another publish replaced because the thread was archived stays in the thread', async () => {
    save('r0', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    await publishReport(event, 'r0', ANA)
    const [old] = dayMessages()

    save('ana', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z')
    save('beto', BETO, ReportMoment.MIDDAY, '2026-11-30T17:15:00.000Z')
    beforeRead = [
      () => {},
      // Ana has edited the old message; before she reads the day back, the
      // thread is archived and Beto's publish puts a fresh message in its place.
      async () => {
        archived.add(THREAD_ID)
        expect(await publishReport(event, 'beto', BETO)).toBe(PublishOutcome.PUBLISHED)
      },
    ]

    expect(await publishReport(event, 'ana', ANA)).toBe(PublishOutcome.PUBLISHED)

    const fresh = dayMessages().find((item) => item.id !== old?.id)
    expect(old?.deleted).toBe(false)
    expect(recorded()).toBe(fresh?.id)
    expect(fresh?.content).toContain('· Ana Residente · 12:10 p. m.')
    expect(fresh?.content).toContain('· Beto Díaz · 12:15 p. m.')
    expect(stored('ana').discordMessageId).toBe(fresh?.id)
  })

  it('when two residents post the first message at once, only one stays', async () => {
    // Discord takes both posts as new: the nonce does not hold them back.
    dedupe = false
    save('ana', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    save('beto', BETO, ReportMoment.MORNING, '2026-11-30T12:10:00.000Z')
    const held = gate()
    dayPostGate = held.gate

    const ana = publishReport(event, 'ana', ANA)
    await held.reached
    expect(await publishReport(event, 'beto', BETO)).toBe(PublishOutcome.PUBLISHED)
    held.release()
    expect(await ana).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(recorded()).toBe(message?.id)
    expect(message?.content).toContain('· Ana Residente · 6:52 a. m.')
    expect(message?.content).toContain('· Beto Díaz · 7:10 a. m.')
    expect(thread.filter((item) => item.deleted)).toHaveLength(1)
    expect(stored('ana').discordMessageId).toBe(message?.id)
    expect(stored('beto').discordMessageId).toBe(message?.id)
  })

  it("a site's report goes to every thread of the site", async () => {
    siblings = [SITE_55, SITE_56]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    // Its own project's thread first, then the others, by code.
    expect(dayMessages().map((message) => message.threadId)).toEqual([
      THREAD_ID,
      THREAD_55,
      THREAD_56,
    ])
    const titles = [
      [THREAD_ID, '**0054 · Magangué Occidente** (con 0055 y 0056) — lunes 30 de noviembre'],
      [THREAD_55, '**0055 · Magangué Occidente 2** (con 0054 y 0056) — lunes 30 de noviembre'],
      [THREAD_56, '**0056 · Magangué Occidente 3** (con 0054 y 0055) — lunes 30 de noviembre'],
    ]
    for (const [inThread, title] of titles) {
      const [message] = dayMessages(inThread)
      expect(dayMessages(inThread)).toHaveLength(1)
      expect(message?.content.split('\n')[0]).toBe(title)
      expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra')
      expect(fileMessages(inThread).map((item) => [item.content, item.files])).toEqual([
        ['📎 Mañana · 6:52 a. m. · Ana Residente', ['p1']],
      ])
    }
    // Each project keeps its own record of the day's message, keyed by itself.
    expect([recorded(), recorded(PROJECT_55), recorded(PROJECT_56)]).toEqual(
      [THREAD_ID, THREAD_55, THREAD_56].map((inThread) => dayMessages(inThread)[0]?.id),
    )
    expect(discord.postToThread).toHaveBeenCalledWith(
      event,
      THREAD_55,
      expect.any(String),
      [],
      `day:${PROJECT_55}:${DAY}`,
    )
    expect(repository.recordSiteDayMessage).toHaveBeenCalledWith(
      event,
      'r1',
      PROJECT_56,
      dayMessages(THREAD_56)[0]?.id,
      false,
    )
    expect(stored('r1').discordMessageId).toBe(dayMessages(THREAD_ID)[0]?.id)
    expectEveryFileOnceIn([THREAD_ID, THREAD_55, THREAD_56])

    // The next report edits the three.
    save('r2', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z')
    expect(await publishReport(event, 'r2', ANA)).toBe(PublishOutcome.PUBLISHED)
    for (const inThread of [THREAD_ID, THREAD_55, THREAD_56]) {
      const [message] = dayMessages(inThread)
      expect(dayMessages(inThread)).toHaveLength(1)
      expect(message?.edits).toBe(1)
      expect(message?.content).toContain('**Mediodía** · Ana Residente · 12:10 p. m.')
    }
  })

  it("a sibling's 500 still fails the publish and the retry repeats nothing", async () => {
    siblings = [SITE_55, SITE_56]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1'), photo('p2')])
    // Discord is in trouble in the second thread of the three: not a thread the bot cannot reach.
    refusals.set(THREAD_55, DISCORD_DOWN)

    await expect(publishReport(event, 'r1', ANA)).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })

    // The other two have it all; the one that failed has nothing; nothing counts as done.
    for (const inThread of [THREAD_ID, THREAD_56]) {
      expect(dayMessages(inThread)).toHaveLength(1)
      expect(fileMessages(inThread).map((item) => item.files)).toEqual([['p1', 'p2']])
    }
    expect(live(THREAD_55)).toEqual([])
    expect(stored('r1').discordMessageId).toBeNull()
    expect(stored('r1').media.map((media) => media.discordMessageId)).toEqual([null, null])
    const first = [dayMessages(THREAD_ID)[0]?.id, dayMessages(THREAD_56)[0]?.id]

    // Hours later the thread is back, and Discord no longer matches the first attempt's nonces.
    refusals.clear()
    dedupe = false
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect([dayMessages(THREAD_ID)[0]?.id, dayMessages(THREAD_56)[0]?.id]).toEqual(first)
    for (const inThread of [THREAD_ID, THREAD_55, THREAD_56]) {
      expect(dayMessages(inThread)).toHaveLength(1)
      expect(fileMessages(inThread).map((item) => item.files)).toEqual([['p1', 'p2']])
    }
    expect(stored('r1').discordMessageId).toBe(dayMessages(THREAD_ID)[0]?.id)
    expectEveryFileOnceIn([THREAD_ID, THREAD_55, THREAD_56])
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.ALREADY_PUBLISHED)
  })

  it('a sibling thread the bot cannot reach is skipped, and the report is still published', async () => {
    siblings = [SITE_55, SITE_56]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    // The bot was never let into 0055's thread, and 0056's no longer exists.
    refusals.set(THREAD_55, MISSING_ACCESS)
    refusals.set(THREAD_56, UNKNOWN_CHANNEL)

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages().map((message) => message.threadId)).toEqual([THREAD_ID])
    expect(fileMessages().map((message) => [message.threadId, message.files])).toEqual([
      [THREAD_ID, ['p1']],
    ])
    // Published as far as it can reach: the report and its file are marked.
    expect(stored('r1').discordMessageId).toBe(dayMessages(THREAD_ID)[0]?.id)
    expect(stored('r1').media[0]?.discordMessageId).toBe(fileMessages(THREAD_ID)[0]?.id)
    // Each skip is in the log: which project and thread, and what Discord said; never what the report says.
    const skips = vi
      .mocked(logger.error)
      .mock.calls.filter(
        ([, error]) => error instanceof Error && error.message.includes('Se salta'),
      )
      .map(([scope, error]) => [scope, error instanceof Error ? error.message : ''])
    expect(skips).toEqual([
      [
        'discord',
        `Se salta el hilo de la obra 0055 (${THREAD_55}): Discord respondió 403, código 50001.`,
      ],
      [
        'discord',
        `Se salta el hilo de la obra 0056 (${THREAD_56}): Discord respondió 404, código 10003.`,
      ],
    ])
    expect(JSON.stringify(skips)).not.toContain('Logro')

    // Once the bot can post there, the next report of the day reaches them, with the whole day.
    refusals.clear()
    save('r2', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z')
    expect(await publishReport(event, 'r2', ANA)).toBe(PublishOutcome.PUBLISHED)
    for (const inThread of [THREAD_ID, THREAD_55, THREAD_56]) {
      expect(dayMessages(inThread)).toHaveLength(1)
      expect(dayMessages(inThread)[0]?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
      expect(dayMessages(inThread)[0]?.content).toContain(
        '**Mediodía** · Ana Residente · 12:10 p. m.',
      )
    }
  })

  it('a bare 403 on a sibling is not a thread the bot cannot reach: it fails, and the retry posts it', async () => {
    siblings = [SITE_55]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    refusals.set(THREAD_55, BARE_FORBIDDEN)

    await expect(publishReport(event, 'r1', ANA)).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })
    expect(stored('r1').discordMessageId).toBeNull()
    expect(
      vi
        .mocked(logger.error)
        .mock.calls.some(
          ([, error]) => error instanceof Error && error.message.includes('Se salta'),
        ),
    ).toBe(false)

    refusals.clear()
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)
    for (const inThread of [THREAD_ID, THREAD_55]) {
      expect(dayMessages(inThread)).toHaveLength(1)
      expect(fileMessages(inThread)).toHaveLength(1)
    }
  })

  it('a sibling that refuses an old report is left out, and nothing is posted there twice', async () => {
    siblings = [SITE_55, SITE_56]
    save('old', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    // The other projects of the terrain no longer take this report: it is past its days there.
    refusedInSiblings.add('old')
    dedupe = false

    expect(await publishReport(event, 'old', ANA)).toBe(PublishOutcome.PUBLISHED)

    // Its own thread has it all. The first sibling got the one message it was refused to
    // record, and the next one nothing: the refusal is the report's, not the thread's.
    expect(dayMessages(THREAD_ID)).toHaveLength(1)
    expect(fileMessages(THREAD_ID)).toHaveLength(1)
    expect(live(THREAD_55)).toHaveLength(1)
    expect(live(THREAD_56)).toEqual([])
    expect(stored('old').discordMessageId).toBe(dayMessages(THREAD_ID)[0]?.id)
    const left = vi
      .mocked(logger.error)
      .mock.calls.filter(
        ([, error]) => error instanceof Error && error.message.includes('Se deja fuera'),
      )
    expect(left).toHaveLength(1)

    // Published: a retry posts nothing more anywhere.
    const posts = log.filter(([kind]) => kind === 'post').length
    expect(await publishReport(event, 'old', ANA)).toBe(PublishOutcome.ALREADY_PUBLISHED)
    expect(log.filter(([kind]) => kind === 'post')).toHaveLength(posts)
  })

  it("when the report's own project refuses it, no other thread is written", async () => {
    siblings = [SITE_55, SITE_56]
    save('old', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    // Past its 15 days the database refuses it in its own project too: the phone is told no, as today.
    repository.recordDayMessage.mockRejectedValueOnce(
      apiError('FORBIDDEN', 'No tienes acceso a este proyecto.'),
    )

    await expect(publishReport(event, 'old', ANA)).rejects.toMatchObject({
      data: { status: 'FORBIDDEN' },
    })
    expect(live(THREAD_55)).toEqual([])
    expect(live(THREAD_56)).toEqual([])
  })

  it("the report's own thread failing still fails the publish", async () => {
    siblings = [SITE_55, SITE_56]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    // Its own thread is one the bot cannot reach: that is not skipped, as it never was.
    refusals.set(THREAD_ID, MISSING_ACCESS)

    await expect(publishReport(event, 'r1', ANA)).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })

    // The others still got it, and nothing counts as done.
    expect(dayMessages().map((message) => message.threadId)).toEqual([THREAD_55, THREAD_56])
    expect(stored('r1').discordMessageId).toBeNull()
    expect(stored('r1').media[0]?.discordMessageId).toBeNull()

    // A project alone, the same: as in production.
    reports = []
    thread = []
    siblings = []
    save('r9', BETO, ReportMoment.MORNING, '2026-11-30T12:10:00.000Z')
    await expect(publishReport(event, 'r9', BETO)).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })
    expect(stored('r9').discordMessageId).toBeNull()
  })

  it('a project that leaves the terrain while the report goes out is let go, and the phone is never told no', async () => {
    siblings = [SITE_55, SITE_56]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    // An admin separates 0055 right after the first write: the read that follows no longer has it.
    beforeRead = [
      () => {},
      () => {
        siblings = [SITE_56]
      },
    ]

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages().map((message) => message.threadId)).toEqual([THREAD_ID, THREAD_56])
    expect(dayMessages(THREAD_ID)[0]?.content.split('\n')[0]).toBe(
      '**0054 · Magangué Occidente** (con 0056) — lunes 30 de noviembre',
    )
    expect(fileMessages().map((message) => message.threadId)).toEqual([THREAD_ID, THREAD_56])
    expect(stored('r1').discordMessageId).not.toBeNull()
    expect(stored('r1').media[0]?.discordMessageId).not.toBeNull()

    // 0055 leaves just as its message goes out: the database refuses to record it there. Read
    // again, the day no longer has it: it is let go, and the report goes out without it.
    siblings = [SITE_55, SITE_56]
    save('r2', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z')
    onPost = (inThread) => {
      if (inThread === THREAD_55) siblings = [SITE_56]
    }
    expect(await publishReport(event, 'r2', ANA)).toBe(PublishOutcome.PUBLISHED)
    onPost = null
    expect(stored('r2').discordMessageId).toBe(dayMessages(THREAD_ID)[0]?.id)
  })

  it('a file posted everywhere on a previous attempt whose mark failed is marked on the retry, with no new Discord post', async () => {
    siblings = [SITE_55, SITE_56]
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    // The file goes out in the three threads; marking it published fails throughout this attempt.
    const mark = repository.markMediaPublished.getMockImplementation()
    repository.markMediaPublished.mockRejectedValue(
      apiError('SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.'),
    )

    await expect(publishReport(event, 'r1', ANA)).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })
    if (mark) repository.markMediaPublished.mockImplementation(mark)
    expect(fileMessages()).toHaveLength(3)
    expect(stored('r1').media[0]?.discordMessageId).toBeNull()
    const posts = log.filter(([kind]) => kind === 'post').length

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(log.filter(([kind]) => kind === 'post')).toHaveLength(posts)
    expect(fileMessages(THREAD_ID).map((message) => message.id)).toContain(
      stored('r1').media[0]?.discordMessageId,
    )
    // From here on there is nothing left to do: no thread is written again.
    const calls = log.length
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.ALREADY_PUBLISHED)
    expect(log).toHaveLength(calls)
  })

  it("two residents assigned to different projects of one site share the day's message in every thread", async () => {
    siblings = [SITE_55, SITE_56]
    const threads = [THREAD_ID, THREAD_55, THREAD_56]
    // Ana works on 0054; her morning is already in the three threads.
    save('r0', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    await publishReport(event, 'r0', ANA)
    const messages = threads.map((inThread) => dayMessages(inThread)[0]?.id)

    // Beto works on 0055. His midday report's first edit is slow, and lands
    // after Ana's midday report has gone out everywhere.
    save('beto', BETO, ReportMoment.MIDDAY, '2026-11-30T17:05:00.000Z', [], {}, PROJECT_55)
    const held = gate()
    editGate = held.gate
    const beto = publishReport(event, 'beto', BETO)
    await held.reached

    save('ana', ANA, ReportMoment.MIDDAY, '2026-11-30T17:20:00.000Z')
    expect(await publishReport(event, 'ana', ANA)).toBe(PublishOutcome.PUBLISHED)
    held.release()
    expect(await beto).toBe(PublishOutcome.PUBLISHED)

    threads.forEach((inThread, index) => {
      const [message] = dayMessages(inThread)
      expect(dayMessages(inThread).map((item) => item.id)).toEqual([messages[index]])
      expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
      expect(message?.content).toContain('**Mediodía** · Beto Díaz · 12:05 p. m.')
      expect(message?.content).toContain('**Mediodía** · Ana Residente · 12:20 p. m.')
    })
    expect(stored('beto').discordMessageId).toBe(dayMessages(THREAD_55)[0]?.id)
    expect(stored('ana').discordMessageId).toBe(dayMessages(THREAD_ID)[0]?.id)
  })

  it('a site with one threadless project still posts to the others', async () => {
    siblings = [{ ...SITE_55, threadId: null }]
    // Beto's report is filed in 0055, which has no thread.
    save(
      'beto',
      BETO,
      ReportMoment.MORNING,
      '2026-11-30T12:10:00.000Z',
      [photo('p1')],
      {},
      PROJECT_55,
    )

    expect(await publishReport(event, 'beto', BETO)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages().map((item) => item.threadId)).toEqual([THREAD_ID])
    expect(message?.content.split('\n')[0]).toBe(
      '**0054 · Magangué Occidente** (con 0055) — lunes 30 de noviembre',
    )
    expect(fileMessages().map((item) => [item.threadId, item.files])).toEqual([[THREAD_ID, ['p1']]])
    expect(repository.recordSiteDayMessage).toHaveBeenCalledWith(
      event,
      'beto',
      PROJECT_ID,
      message?.id,
      false,
    )
    expect(repository.recordDayMessage).not.toHaveBeenCalled()
    expect(stored('beto').discordMessageId).toBe(message?.id)
    expectEveryFileOnceIn([THREAD_ID])

    // Only when no project of the site has a thread is there nowhere to post.
    threadId = null
    save('beto2', BETO, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z', [], {}, PROJECT_55)
    expect(await publishReport(event, 'beto2', BETO)).toBe(PublishOutcome.NO_CHANNEL)
    expect(stored('beto2').discordMessageId).toBeNull()
  })

  it('a lone project publishes exactly as before', async () => {
    // A day of one project alone, through what can happen to it: an answer
    // lost, files in two messages, a second report, the thread archived, a
    // retry of what already went out.
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [...photos(11), audio('a1')])
    failures = ['after']
    await expect(publishReport(event, 'r1', ANA)).rejects.toThrow()
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)
    save('r2', BETO, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z', [photo('p20')])
    expect(await publishReport(event, 'r2', BETO)).toBe(PublishOutcome.PUBLISHED)
    archived.add(THREAD_ID)
    save('r3', ANA, ReportMoment.AFTERNOON, '2026-11-30T21:30:00.000Z', [photo('p30')])
    expect(await publishReport(event, 'r3', ANA)).toBe(PublishOutcome.PUBLISHED)
    expect(await publishReport(event, 'r3', ANA)).toBe(PublishOutcome.ALREADY_PUBLISHED)

    expect(log).toEqual([
      [
        'post',
        THREAD_ID,
        DAY_KEY,
        [
          '**0054 · Magangué Occidente** — lunes 30 de noviembre',
          '',
          '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r1',
          '',
          '**Mediodía** · sin reporte',
          '**Tarde** · sin reporte',
        ].join('\n'),
        [],
      ],
      [
        'post',
        THREAD_ID,
        DAY_KEY,
        [
          '**0054 · Magangué Occidente** — lunes 30 de noviembre',
          '',
          '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r1',
          '',
          '**Mediodía** · sin reporte',
          '**Tarde** · sin reporte',
        ].join('\n'),
        [],
      ],
      [
        'post',
        THREAD_ID,
        '{"reportId":"r1","files":["p1","p2","p3","p4","p5","p6","p7","p8","p9","p10"]}',
        '📎 Mañana · 6:52 a. m. · Ana Residente',
        [
          'foto-1.jpg',
          'foto-2.jpg',
          'foto-3.jpg',
          'foto-4.jpg',
          'foto-5.jpg',
          'foto-6.jpg',
          'foto-7.jpg',
          'foto-8.jpg',
          'foto-9.jpg',
          'foto-10.jpg',
        ],
      ],
      [
        'post',
        THREAD_ID,
        '{"reportId":"r1","files":["p11","a1"]}',
        '📎 Mañana · 6:52 a. m. · Ana Residente',
        ['foto-11.jpg', 'nota-de-voz-12.webm'],
      ],
      [
        'edit',
        THREAD_ID,
        'm1',
        [
          '**0054 · Magangué Occidente** — lunes 30 de noviembre',
          '',
          '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r1',
          '',
          '**Mediodía** · Beto Díaz · 12:10 p. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r2',
          '',
          '**Tarde** · sin reporte',
        ].join('\n'),
      ],
      [
        'post',
        THREAD_ID,
        '{"reportId":"r2","files":["p20"]}',
        '📎 Mediodía · 12:10 p. m. · Beto Díaz',
        ['foto-1.jpg'],
      ],
      [
        'edit',
        THREAD_ID,
        'm1',
        [
          '**0054 · Magangué Occidente** — lunes 30 de noviembre',
          '',
          '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r1',
          '',
          '**Mediodía** · Beto Díaz · 12:10 p. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r2',
          '',
          '**Tarde** · Ana Residente · 4:30 p. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r3',
        ].join('\n'),
      ],
      [
        'post',
        THREAD_ID,
        `${DAY_KEY}:m1`,
        [
          '**0054 · Magangué Occidente** — lunes 30 de noviembre',
          '',
          '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r1',
          '',
          '**Mediodía** · Beto Díaz · 12:10 p. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r2',
          '',
          '**Tarde** · Ana Residente · 4:30 p. m. · 📍 En obra',
          '**Qué se logró**',
          '• 🏆 Logro de r3',
        ].join('\n'),
        [],
      ],
      [
        'post',
        THREAD_ID,
        '{"reportId":"r3","files":["p30"]}',
        '📎 Tarde · 4:30 p. m. · Ana Residente',
        ['foto-1.jpg'],
      ],
    ])
  })

  it('without a thread, or without the bot, nothing is posted and the report stays unpublished', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    threadId = null

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.NO_CHANNEL)

    threadId = THREAD_ID
    discord.isDiscordConfigured.mockReturnValue(false)
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.NO_CHANNEL)

    expect(thread).toEqual([])
    expect(stored('r1').discordMessageId).toBeNull()
    expect(repository.recordDayMessage).not.toHaveBeenCalled()
  })

  it("a project that gets its thread later carries the day's earlier reports", async () => {
    threadId = null
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])
    save('b1', BETO, ReportMoment.MORNING, '2026-11-30T12:30:00.000Z', [photo('p2')])
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.NO_CHANNEL)
    expect(await publishReport(event, 'b1', BETO)).toBe(PublishOutcome.NO_CHANNEL)

    // An admin gives the project its thread; Ana's next report goes out.
    threadId = THREAD_ID
    save('r2', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z', [photo('p3')])
    expect(await publishReport(event, 'r2', ANA)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
    expect(message?.content).toContain('**Mañana** · Beto Díaz · 7:30 a. m.')
    expect(message?.content).toContain('**Mediodía** · Ana Residente · 12:10 p. m.')
    // Her own earlier report is now published, files and all; Beto's files are his to send.
    expect(stored('r1').discordMessageId).toBe(message?.id)
    expect(fileMessages().map((item) => item.files)).toEqual([['p1'], ['p3']])
    expect(stored('b1').discordMessageId).toBeNull()
  })

  it('with Claude down the report goes out with what was said', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [], {
      achievements: [],
      transcripts: ['Hincado de MG2 terminado.'],
    })

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(ensureExtracted).toHaveBeenCalledWith(
      event,
      [expect.objectContaining({ id: 'r1' })],
      ANA,
    )
    expect(dayMessages()[0]?.content).toContain(
      '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra\n🎙️ Hincado de MG2 terminado.',
    )
  })

  it('only its author publishes a report, and only a saved one', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')

    await expect(publishReport(event, 'r1', BETO)).rejects.toMatchObject({
      data: { status: 'FORBIDDEN' },
    })
    await expect(publishReport(event, 'nope', ANA)).rejects.toMatchObject({
      data: { status: 'NOT_FOUND' },
    })
    expect(thread).toEqual([])
  })
})
