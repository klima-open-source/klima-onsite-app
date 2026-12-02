import type { H3Event } from 'h3'
import type { LedgerCheck, RaisedAlert } from '~/features/visits/alerts'
import type { VisitForReview } from '~/features/visits/types'
import type * as Repository from '~~/server/utils/alerts-repository'
import type * as Discord from '~~/server/utils/discord'
import type * as PublishVisit from '~~/server/utils/publish-visit'
import type * as Robot from '~~/server/utils/reminder-bot'
import type * as Visits from '~~/server/utils/visits-repository'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { alertDetailOf, AlertRule, AlertSeverity } from '~/features/visits/alerts'
import { VisitCloseReason } from '~/features/visits/types'
import { VisitPublishOutcome } from '~~/server/utils/publish-visit'
import { sweepVisits } from '~~/server/utils/sweep-visits'

// The daily sweep, step by step. The database, Discord, the robot's sign-in and the text publisher are
// stand-ins (each has its own tests); the order, the claims, the caps, what is logged and what one failing step
// leaves the others to do are the real ones.

const repository = vi.hoisted(() => ({
  closeStaleVisits: vi.fn<typeof Repository.closeStaleVisits>(),
  visitsToEvaluate: vi.fn<typeof Repository.visitsToEvaluate>(),
  evaluateVisitAlerts: vi.fn<typeof Repository.evaluateVisitAlerts>(),
  evaluateFarmAlerts: vi.fn<typeof Repository.evaluateFarmAlerts>(),
  unpostedAlerts: vi.fn<typeof Repository.unpostedAlerts>(),
  claimPosts: vi.fn<typeof Repository.claimPosts>(),
  releasePosts: vi.fn<typeof Repository.releasePosts>(),
  recordAlertPost: vi.fn<typeof Repository.recordAlertPost>(),
  lastPublishedHead: vi.fn<typeof Repository.lastPublishedHead>(),
  verifyLedgerSince: vi.fn<typeof Repository.verifyLedgerSince>(),
  recordLedgerHeadPost: vi.fn<typeof Repository.recordLedgerHeadPost>(),
  daySummary: vi.fn<typeof Repository.daySummary>(),
  recordDaySummaryPost: vi.fn<typeof Repository.recordDaySummaryPost>(),
}))
vi.mock('~~/server/utils/alerts-repository', () => repository)

const visits = vi.hoisted(() => ({ visitsToPublish: vi.fn<typeof Visits.visitsToPublish>() }))
vi.mock('~~/server/utils/visits-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof Visits>()),
  ...visits,
}))

const publisher = vi.hoisted(() => ({
  publishVisitText: vi.fn<typeof PublishVisit.publishVisitText>(),
}))
vi.mock('~~/server/utils/publish-visit', async (importOriginal) => ({
  ...(await importOriginal<typeof PublishVisit>()),
  ...publisher,
}))

const discord = vi.hoisted(() => ({
  postToThread: vi.fn<typeof Discord.postToThread>(),
  deleteMessage: vi.fn<typeof Discord.deleteMessage>(),
  isDiscordConfigured: vi.fn<typeof Discord.isDiscordConfigured>(),
}))
vi.mock('~~/server/utils/discord', async (importOriginal) => ({
  ...(await importOriginal<typeof Discord>()),
  ...discord,
}))

const robot = vi.hoisted(() => ({
  botSession: vi.fn<typeof Robot.botSession>(),
  endBotSession: vi.fn<typeof Robot.endBotSession>(),
}))
vi.mock('~~/server/utils/reminder-bot', () => robot)

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

/** Matches `discordSecurityChannelId` in vitest.setup.ts. */
const CHANNEL = '1500000000000000001'
/** Wednesday 2 December 2026, 5:30 a. m. in Bogotá. */
const NOW = new Date('2026-12-02T10:30:00Z')
const HASH = 'ab'.repeat(32)
const event = { context: {} } as unknown as H3Event

const visitIds = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']

function raised(alertId: string): RaisedAlert {
  return {
    alertId,
    rule: AlertRule.THEFT,
    severity: AlertSeverity.HIGH,
    technicianName: null,
    reporterName: 'Olivo Técnico',
    farmLabel: '0054 · Magangué Occidente',
    openedAt: '2026-12-01T13:12:00.000Z',
    detail: alertDetailOf(AlertRule.THEFT, {}),
  }
}

function unposted(id: string): VisitForReview {
  return {
    visit: {
      id,
      projectId: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091',
      openedAt: '2026-12-01T13:12:00.000Z',
      technicianName: 'Olivo Técnico',
    },
    closing: { closedAt: '2026-12-01T15:47:00.000Z', reason: VisitCloseReason.TECHNICIAN },
    farm: {
      id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091',
      code: '0054',
      name: 'Magangué Occidente',
      discordThreadId: '1384510618622758952',
    },
    review: null,
    goodReview: null,
    text: null,
    textsReceivedAt: null,
    media: [],
    postedMessageId: null,
  }
}

const WHOLE: LedgerCheck = {
  ok: true,
  brokenAt: null,
  unlinked: null,
  lastSeq: 1290,
  lastHash: HASH,
  complete: true,
}

const realRuntimeConfig = useRuntimeConfig
let posts: Array<{ channel: string; content: string; key: string }>

beforeEach(() => {
  vi.clearAllMocks()
  posts = []
  robot.botSession.mockResolvedValue('bot-token')
  robot.endBotSession.mockResolvedValue()
  discord.isDiscordConfigured.mockReturnValue(true)
  discord.postToThread.mockImplementation(async (_event, channel, content, _files, key) => {
    posts.push({ channel, content, key })
    return { id: String(9000 + posts.length), content }
  })
  repository.closeStaleVisits.mockResolvedValue({ closed: 2, capped: false })
  repository.visitsToEvaluate.mockResolvedValue(visitIds)
  repository.evaluateVisitAlerts.mockResolvedValue([])
  repository.evaluateFarmAlerts.mockResolvedValue(0)
  repository.unpostedAlerts.mockResolvedValue([raised('a1a1a1a1-0000-4000-8000-000000000001')])
  repository.claimPosts.mockImplementation(async (_event, _token, keys) => [...keys])
  repository.releasePosts.mockResolvedValue()
  repository.recordAlertPost.mockImplementation(async (_event, _token, _id, messageId) => messageId)
  repository.lastPublishedHead.mockResolvedValue({ seq: 1200, hash: 'cd'.repeat(32) })
  repository.verifyLedgerSince.mockResolvedValue(WHOLE)
  repository.recordLedgerHeadPost.mockImplementation(
    async (_event, _token, _day, messageId) => messageId,
  )
  repository.daySummary.mockResolvedValue({
    counts: { visits: 14, high: 1, medium: 0, low: 2 },
    lows: { [AlertRule.LATE]: 2 },
  })
  repository.recordDaySummaryPost.mockImplementation(
    async (_event, _token, _day, messageId) => messageId,
  )
  visits.visitsToPublish.mockResolvedValue([
    unposted(visitIds[0] ?? ''),
    unposted(visitIds[1] ?? ''),
  ])
  publisher.publishVisitText.mockResolvedValue(VisitPublishOutcome.PUBLISHED)
})

// Not `unstubAllGlobals`: that would also remove the h3 helpers the setup file installs.
afterEach(() => {
  vi.stubGlobal('useRuntimeConfig', realRuntimeConfig)
})

describe('sweepVisits', () => {
  it('closes what was left open, evaluates, and posts the summary with the ledger head', async () => {
    await expect(sweepVisits(event, NOW)).resolves.toEqual({
      closed: 2,
      evaluated: 2,
      posted: 1,
      published: 2,
      headPosted: true,
      summaryPosted: true,
    })

    expect(repository.evaluateVisitAlerts.mock.calls.map(([, token, id]) => [token, id])).toEqual(
      visitIds.map((id) => ['bot-token', id]),
    )
    expect(repository.evaluateFarmAlerts).toHaveBeenCalledWith(event, 'bot-token')
    // Everything goes to the private channel, each with its own namespaced key.
    expect(posts.map(({ channel, key }) => [channel, key])).toEqual([
      [CHANNEL, 'om-alert:a1a1a1a1-0000-4000-8000-000000000001'],
      [CHANNEL, 'om-registro:2026-12-02'],
      [CHANNEL, 'om-resumen:2026-12-01'],
    ])
    expect(posts[0]?.content).toContain('🚨 **Alerta O&M · alta** — Robo o faltante reportado')
    // The record is checked from the last head published, and today's head is posted whole and recorded.
    expect(repository.verifyLedgerSince).toHaveBeenCalledWith(
      event,
      'bot-token',
      { seq: 1200, hash: 'cd'.repeat(32) },
      5000,
    )
    expect(posts[1]?.content).toContain('íntegro hasta el #1.290 (revisado desde el #1.200)')
    expect(posts[1]?.content).toContain(HASH)
    expect(repository.recordLedgerHeadPost).toHaveBeenCalledWith(
      event,
      'bot-token',
      '2026-12-02',
      '9002',
      WHOLE,
    )
    // The summary is yesterday's, a Bogotá day.
    expect(repository.daySummary).toHaveBeenCalledWith(event, 'bot-token', '2026-12-01')
    expect(posts[2]?.content).toContain('🧾 **O&M · martes 1 de diciembre:** 14 visitas')
    expect(posts[2]?.content).toContain('Bajas: 2 × Llegó tarde al servidor.')
    expect(repository.recordDaySummaryPost).toHaveBeenCalledWith(
      event,
      'bot-token',
      '2026-12-01',
      '9003',
    )
    expect(robot.endBotSession).toHaveBeenCalledWith(event, 'bot-token')
  })

  it('publishes closed visits with no post, text only, and counts only what went out', async () => {
    publisher.publishVisitText
      .mockResolvedValueOnce(VisitPublishOutcome.PUBLISHED)
      .mockResolvedValueOnce(VisitPublishOutcome.ALREADY_PUBLISHED)

    const outcome = await sweepVisits(event, NOW)

    expect(
      publisher.publishVisitText.mock.calls.map(([, token, visit]) => [token, visit.visit.id]),
    ).toEqual(visitIds.map((id) => ['bot-token', id]))
    expect(outcome.published).toBe(1)
  })

  it('a farm without a thread is skipped without error, and one visit that fails leaves the next to go', async () => {
    publisher.publishVisitText
      .mockResolvedValueOnce(VisitPublishOutcome.NO_CHANNEL)
      .mockRejectedValueOnce(new Error('Discord caído'))

    const outcome = await sweepVisits(event, NOW)

    expect(outcome.published).toBe(0)
    expect(publisher.publishVisitText).toHaveBeenCalledTimes(2)
    expect(outcome.summaryPosted).toBe(true)
  })

  it('each step on its own: one that fails is logged and the others still run', async () => {
    repository.closeStaleVisits.mockRejectedValue(new Error('base caída'))
    repository.visitsToEvaluate.mockRejectedValue(new Error('base caída'))
    repository.unpostedAlerts.mockRejectedValue(new Error('base caída'))

    const outcome = await sweepVisits(event, NOW)

    expect(outcome).toMatchObject({
      closed: 0,
      evaluated: 0,
      posted: 0,
      published: 2,
      headPosted: true,
      summaryPosted: true,
    })
    expect(
      vi.mocked(logger.error).mock.calls.filter(([scope]) => scope === 'oym-sweep'),
    ).toHaveLength(3)
  })

  it('one visit that cannot be evaluated leaves the others, and the farms, to be', async () => {
    repository.evaluateVisitAlerts.mockRejectedValueOnce(new Error('base caída'))

    const outcome = await sweepVisits(event, NOW)

    expect(outcome.evaluated).toBe(1)
    expect(repository.evaluateFarmAlerts).toHaveBeenCalled()
  })

  it('a second run the same day posts nothing new: everything is claimed or recorded', async () => {
    repository.claimPosts.mockResolvedValue([])

    const outcome = await sweepVisits(event, NOW)

    expect(posts).toEqual([])
    expect(outcome).toMatchObject({ posted: 0, headPosted: false, summaryPosted: false })
    expect(repository.daySummary).not.toHaveBeenCalled()
  })

  it('a day message that fails is given back for the next run', async () => {
    discord.postToThread.mockImplementation(async (_event, channel, content, _files, key) => {
      if (key.startsWith('om-resumen:')) throw new Error('Discord caído')
      posts.push({ channel, content, key })
      return { id: String(9000 + posts.length), content }
    })

    const outcome = await sweepVisits(event, NOW)

    expect(outcome.summaryPosted).toBe(false)
    expect(repository.releasePosts).toHaveBeenCalledWith(event, 'bot-token', [
      'om-resumen:2026-12-01',
    ])
    expect(repository.recordDaySummaryPost).not.toHaveBeenCalled()
  })

  it('a broken record is posted as such, and recorded without a link', async () => {
    const broken: LedgerCheck = { ...WHOLE, ok: false, brokenAt: 1250, lastSeq: 1249 }
    repository.verifyLedgerSince.mockResolvedValue(broken)

    await sweepVisits(event, NOW)

    expect(posts.find(({ key }) => key === 'om-registro:2026-12-02')?.content).toBe(
      '⛔ **Registro O&M · miércoles 2 de diciembre:** el registro no cuadra desde el #1.250. Avisa a jurídica.',
    )
    expect(repository.recordLedgerHeadPost).toHaveBeenCalledWith(
      event,
      'bot-token',
      '2026-12-02',
      expect.any(String),
      broken,
    )
    expect(logger.error).toHaveBeenCalledWith(
      'oym-sweep',
      expect.objectContaining({ message: expect.stringContaining('does not verify') }),
    )
  })

  it('without a private channel the alerts are evaluated and stored, nothing is posted, and it is logged once', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({
      ...realRuntimeConfig(),
      discordSecurityChannelId: '',
    }))

    const outcome = await sweepVisits(event, NOW)

    expect(repository.evaluateVisitAlerts).toHaveBeenCalledTimes(2)
    expect(repository.verifyLedgerSince).toHaveBeenCalled()
    expect(posts).toEqual([])
    expect(repository.unpostedAlerts).not.toHaveBeenCalled()
    expect(outcome).toMatchObject({
      posted: 0,
      headPosted: false,
      summaryPosted: false,
      published: 2,
    })
    expect(
      vi
        .mocked(logger.error)
        .mock.calls.filter(
          ([, err]) => err instanceof Error && err.message.includes('No private channel'),
        ),
    ).toHaveLength(1)
  })

  it('a cap reached is logged, and the rest waits for the next run', async () => {
    repository.visitsToEvaluate.mockResolvedValue(
      Array.from({ length: 300 }, () => visitIds[0] ?? ''),
    )
    repository.closeStaleVisits.mockResolvedValue({ closed: 400, capped: true })

    await sweepVisits(event, NOW)

    const caps = vi
      .mocked(logger.error)
      .mock.calls.filter(([, err]) => err instanceof Error && err.message.includes('cap'))
    expect(caps).toHaveLength(2)
  })

  it('the robot session is always closed, and without it nothing runs', async () => {
    repository.daySummary.mockRejectedValue(new Error('base caída'))
    await sweepVisits(event, NOW)
    expect(robot.endBotSession).toHaveBeenCalledTimes(1)

    robot.botSession.mockRejectedValueOnce(new Error('sin robot'))
    await expect(sweepVisits(event, NOW)).rejects.toThrow('sin robot')
    expect(repository.closeStaleVisits).toHaveBeenCalledTimes(1)
  })
})
