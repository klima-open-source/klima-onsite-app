import type { H3Event } from 'h3'
import type { DayMessage } from '~/features/reports/discord-message'
import type * as Discord from '~~/server/utils/discord'
import type * as ReportMedia from '~~/server/utils/report-media'
import type * as ReportReview from '~~/server/utils/report-review'
import type * as Repository from '~~/server/utils/reports-repository'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MediaKind, ReportMoment, SiteStatus } from '~/features/reports/types'
import { DiscordEdit, messageNonce } from '~~/server/utils/discord'
import { PublishOutcome, publishReport } from '~~/server/utils/publish-report'

type DayReport = DayMessage['reports'][number]

// How a project's day reaches its Discord thread: one text message per project
// and day, edited as each report arrives, and each report's files below it.
// Discord is a stand-in that does what the real one does with a nonce it has
// already seen — it creates nothing and answers with the message it has, as it
// is now — and the database is a stand-in that keeps what is recorded.

const repository = vi.hoisted(() => ({
  findPublishableReport: vi.fn<typeof Repository.findPublishableReport>(),
  findDayReports: vi.fn<typeof Repository.findDayReports>(),
  loadProjectDay: vi.fn<typeof Repository.loadProjectDay>(),
  recordDayMessage: vi.fn<typeof Repository.recordDayMessage>(),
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

const event = { context: {} } as H3Event

// ─── The stand-in database ───────────────────────────────────────────────────

interface Stored {
  report: Repository.PublishableReport
  day: DayReport
}

let reports: Stored[]
let threadId: string | null
let dayMessageId: string | null

const NAMES: Record<string, string> = { [ANA]: 'Ana Residente', [BETO]: 'Beto Díaz' }

function photo(id: string): Repository.StoredMedia {
  return {
    id,
    kind: MediaKind.PHOTO,
    storagePath: `${PROJECT_ID}/report/${id}.jpg`,
    mime: 'image/jpeg',
    discordMessageId: null,
    transcript: null,
  }
}

const photos = (count: number, from = 1) =>
  Array.from({ length: count }, (_, index) => photo(`p${from + index}`))

/** A report saved for the project that day, the way `submit_report` and a review left it. */
function save(
  id: string,
  authorId: string,
  moment: ReportMoment,
  capturedAt: string,
  media: Repository.StoredMedia[] = [],
  day: Partial<DayReport> = {},
): void {
  reports.push({
    report: {
      id,
      projectId: PROJECT_ID,
      projectName: '0054 Magangué Occidente',
      authorId,
      authorName: NAMES[authorId] ?? 'Sin nombre',
      reportDate: DAY,
      moment,
      capturedAt,
      discordThreadId: null,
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

/** As the database answers: the project's thread as it is now. */
const withThread = (report: Repository.PublishableReport) => ({
  ...report,
  discordThreadId: threadId,
})

// ─── The stand-in Discord ────────────────────────────────────────────────────

interface Posted {
  id: string
  content: string
  files: string[]
  edits: number
  deleted: boolean
}
let thread: Posted[]
let seenNonces: Map<string, string>
/** Off: two posts with one nonce both create a message, as when they land minutes apart. */
let dedupe: boolean
/** How the next post fails: before Discord gets it, or after it created the message. */
let failures: Array<'before' | 'after' | null>
/** The thread is archived: Discord refuses edits in it until a new message brings it back. */
let archived: boolean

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

const live = () => thread.filter((message) => !message.deleted)
const dayMessages = () => live().filter((message) => message.files.length === 0)
const fileMessages = () => live().filter((message) => message.files.length > 0)

beforeEach(() => {
  vi.resetAllMocks()
  // 6:00 p. m. in Bogotá: all three moments of the day have begun.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T23:00:00.000Z'))

  reports = []
  threadId = THREAD_ID
  dayMessageId = null
  thread = []
  seenNonces = new Map()
  dedupe = true
  failures = []
  archived = false
  beforeRead = []
  editGate = null
  dayPostGate = null

  repository.findPublishableReport.mockImplementation(async (_event, id) => {
    const found = reports.find((item) => item.report.id === id)
    return found ? withThread(found.report) : null
  })
  repository.findDayReports.mockImplementation(async (_event, day) =>
    reports
      .filter((item) => item.report.authorId === day.authorId)
      .map((item) => withThread(item.report))
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
  )
  repository.loadProjectDay.mockImplementation(async () => {
    await beforeRead.shift()?.()
    return {
      messageId: dayMessageId,
      day: {
        projectCode: '0054',
        projectName: 'Magangué Occidente',
        reportDate: DAY,
        reports: reports
          .map((item) => item.day)
          .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
      },
    }
  })
  repository.recordDayMessage.mockImplementation(async (_event, _reportId, messageId, replace) => {
    if (replace || dayMessageId === null) dayMessageId = messageId
    return dayMessageId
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

  discord.postToThread.mockImplementation(async (_event, _thread, content, files, key) => {
    const failure = failures.shift() ?? null
    if (failure === 'before') throw new Error('Discord is down')
    archived = false

    const nonce = messageNonce(key)
    const seen = dedupe ? thread.find((message) => message.id === seenNonces.get(nonce)) : undefined
    let message = seen
    if (!message) {
      message = {
        id: `m${thread.length + 1}`,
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
  discord.editMessage.mockImplementation(async (_event, _thread, messageId, content) => {
    const held = editGate
    editGate = null
    if (held) {
      held.reached()
      await held.release
    }
    const message = live().find((item) => item.id === messageId)
    if (!message) return DiscordEdit.GONE
    if (archived) return DiscordEdit.UNEDITABLE
    message.content = content
    message.edits += 1
    return DiscordEdit.EDITED
  })
  discord.deleteMessage.mockImplementation(async (_event, _thread, messageId) => {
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

describe('publishReport', () => {
  it('the first report of the day posts, the second edits the same message', async () => {
    // 11:52Z and 17:10Z: 6:52 a. m. and 12:10 p. m. in Bogotá.
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', [photo('p1')])

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(message?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra')
    expect(dayMessageId).toBe(message?.id)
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

  it('a morning report publishes on its own', async () => {
    vi.setSystemTime(new Date('2026-11-30T12:30:00.000Z'))
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(dayMessages().map((item) => item.content)).toEqual([
      [
        '**0054 · Magangué Occidente** — lunes 30 de noviembre',
        '',
        '**Mañana** · Ana Residente · 6:52 a. m. · 📍 En obra',
        '**Problemas y logros**',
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
    expect(dayMessageId).toBeNull()
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    expect(thread).toHaveLength(1)
    expect(dayMessageId).toBe(thread[0]?.id)
  })

  it('a deleted message is posted again and recorded', async () => {
    save('r1', ANA, ReportMoment.MORNING, '2026-11-30T11:52:00.000Z')
    // Someone deleted the day's message in Discord.
    dayMessageId = 'm-borrado'

    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    const [message] = dayMessages()
    expect(dayMessages()).toHaveLength(1)
    expect(message?.content).toContain('**Mañana** · Ana Residente')
    expect(dayMessageId).toBe(message?.id)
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
    archived = true
    save('r1', ANA, ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z')
    expect(await publishReport(event, 'r1', ANA)).toBe(PublishOutcome.PUBLISHED)

    const fresh = dayMessages().find((item) => item.id !== old?.id)
    // The old one stays in the thread, as it was.
    expect(dayMessages().map((item) => item.id)).toEqual([old?.id, fresh?.id])
    expect(old?.content).not.toContain('Mediodía** · Ana')
    expect(fresh?.content).toContain('**Mañana** · Ana Residente · 6:52 a. m.')
    expect(fresh?.content).toContain('**Mediodía** · Ana Residente · 12:10 p. m.')
    expect(dayMessageId).toBe(fresh?.id)
    expect(repository.recordDayMessage).toHaveBeenLastCalledWith(event, 'r1', fresh?.id, true)
    expect(stored('r1').discordMessageId).toBe(fresh?.id)
    expect(archived).toBe(false)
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
        archived = true
        expect(await publishReport(event, 'beto', BETO)).toBe(PublishOutcome.PUBLISHED)
      },
    ]

    expect(await publishReport(event, 'ana', ANA)).toBe(PublishOutcome.PUBLISHED)

    const fresh = dayMessages().find((item) => item.id !== old?.id)
    expect(old?.deleted).toBe(false)
    expect(dayMessageId).toBe(fresh?.id)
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
    expect(dayMessageId).toBe(message?.id)
    expect(message?.content).toContain('· Ana Residente · 6:52 a. m.')
    expect(message?.content).toContain('· Beto Díaz · 7:10 a. m.')
    expect(thread.filter((item) => item.deleted)).toHaveLength(1)
    expect(stored('ana').discordMessageId).toBe(message?.id)
    expect(stored('beto').discordMessageId).toBe(message?.id)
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
