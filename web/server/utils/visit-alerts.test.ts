import type { H3Event } from 'h3'
import type { RaisedAlert } from '~/features/visits/alerts'
import type * as Repository from '~~/server/utils/alerts-repository'
import type * as Discord from '~~/server/utils/discord'
import type * as Robot from '~~/server/utils/reminder-bot'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { alertDetailOf, AlertRule, AlertSeverity } from '~/features/visits/alerts'
import { checkVisitAlerts, deliverAlerts } from '~~/server/utils/visit-alerts'

// How the alerts of a visit reach the auditors' private channel. The database, Discord and the robot's sign-in
// are stand-ins; the claiming, the order, what is given back, what is never posted twice and how long a technician's
// request waits are real.

const repository = vi.hoisted(() => ({
  evaluateVisitAlerts: vi.fn<typeof Repository.evaluateVisitAlerts>(),
  claimPosts: vi.fn<typeof Repository.claimPosts>(),
  notePost: vi.fn<typeof Repository.notePost>(),
  releasePosts: vi.fn<typeof Repository.releasePosts>(),
  recordAlertPost: vi.fn<typeof Repository.recordAlertPost>(),
}))
vi.mock('~~/server/utils/alerts-repository', () => repository)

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
/** `ALERTS_REQUEST_BUDGET_MS`: how long a technician's request waits for its alerts, always. */
const BUDGET_MS = 1_500
const VISIT = '6a3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e'
const HIGH = '1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b'
const MEDIUM = '2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c'

const event = { context: {} } as unknown as H3Event

function raised(alertId: string, severity: AlertSeverity, rule = AlertRule.MOCKED): RaisedAlert {
  return {
    alertId,
    rule,
    severity,
    personName: 'Olivo Técnico',
    reporterName: null,
    farmLabel: '0054 · Magangué Occidente',
    openedAt: '2026-11-30T13:12:00.000Z',
    detail: alertDetailOf(rule, { count: severity === AlertSeverity.HIGH ? 2 : 1 }),
  }
}

/** A technician's request: it waits for its alerts the budget, never more, never less. */
async function check(): Promise<void> {
  const answered = checkVisitAlerts(event, VISIT)
  await vi.advanceTimersByTimeAsync(BUDGET_MS)
  await answered
}

const realRuntimeConfig = useRuntimeConfig

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  robot.botSession.mockResolvedValue('bot-token')
  robot.endBotSession.mockResolvedValue()
  discord.isDiscordConfigured.mockReturnValue(true)
  repository.evaluateVisitAlerts.mockResolvedValue([
    raised(HIGH, AlertSeverity.HIGH),
    raised(MEDIUM, AlertSeverity.MEDIUM),
  ])
  repository.claimPosts.mockImplementation(async (_event, _token, keys) =>
    keys.map((key) => ({ key, messageId: null })),
  )
  repository.notePost.mockResolvedValue()
  repository.releasePosts.mockResolvedValue()
  let message = 0
  discord.postToThread.mockImplementation(async (_event, _channel, content) => ({
    id: String(900 + ++message),
    content,
  }))
  repository.recordAlertPost.mockImplementation(
    async (_event, _token, _alertId, messageId) => messageId,
  )
})

// Not `unstubAllGlobals`: that would also remove the h3 helpers the setup file installs.
afterEach(() => {
  vi.useRealTimers()
  vi.stubGlobal('useRuntimeConfig', realRuntimeConfig)
})

describe('checkVisitAlerts', () => {
  it('only alta and media are posted, each once, to the private channel with its own key', async () => {
    await check()

    expect(repository.evaluateVisitAlerts).toHaveBeenCalledWith(event, 'bot-token', VISIT)
    expect(repository.claimPosts).toHaveBeenCalledWith(
      event,
      'bot-token',
      [`om-alert:${HIGH}`, `om-alert:${MEDIUM}`],
      CHANNEL,
    )
    expect(
      discord.postToThread.mock.calls.map(([, channel, , files, key]) => [channel, files, key]),
    ).toEqual([
      [CHANNEL, [], `om-alert:${HIGH}`],
      [CHANNEL, [], `om-alert:${MEDIUM}`],
    ])
    expect(discord.postToThread.mock.calls[0]?.[2]).toContain(
      '🚨 **Alerta O&M · alta** — Ubicación simulada',
    )
    expect(
      repository.recordAlertPost.mock.calls.map(([, , alertId, messageId]) => [alertId, messageId]),
    ).toEqual([
      [HIGH, '901'],
      [MEDIUM, '902'],
    ])
  })

  it('the message is kept on its claim before it is recorded', async () => {
    await check()

    expect(repository.notePost).toHaveBeenCalledWith(event, 'bot-token', `om-alert:${HIGH}`, '901')
    expect(repository.notePost.mock.invocationCallOrder[0]).toBeLessThan(
      repository.recordAlertPost.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('an alert another run claimed, or already recorded, is not posted again', async () => {
    repository.claimPosts.mockResolvedValue([{ key: `om-alert:${MEDIUM}`, messageId: null }])

    await check()

    expect(discord.postToThread).toHaveBeenCalledTimes(1)
    expect(discord.postToThread.mock.calls[0]?.[4]).toBe(`om-alert:${MEDIUM}`)
  })

  it('an alert a run posted and did not get to record is recorded with its message, never posted twice', async () => {
    repository.claimPosts.mockResolvedValue([
      { key: `om-alert:${HIGH}`, messageId: '777' },
      { key: `om-alert:${MEDIUM}`, messageId: null },
    ])

    await check()

    expect(discord.postToThread).toHaveBeenCalledTimes(1)
    expect(repository.recordAlertPost).toHaveBeenCalledWith(event, 'bot-token', HIGH, '777')
  })

  it('a post that came out twice keeps the first one recorded and deletes the stray', async () => {
    repository.recordAlertPost.mockResolvedValue('777')

    await check()

    expect(discord.deleteMessage).toHaveBeenCalledWith(event, CHANNEL, '901')
    expect(discord.deleteMessage).toHaveBeenCalledWith(event, CHANNEL, '902')
  })

  it('a post that fails is given back for the next run, and the others still go', async () => {
    discord.postToThread.mockRejectedValueOnce(new Error('Discord caído'))

    await check()

    expect(repository.releasePosts).toHaveBeenCalledWith(event, 'bot-token', [`om-alert:${HIGH}`])
    expect(repository.recordAlertPost).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith('oym-alerts', expect.any(Error))
  })

  it('a post that went out but could not be recorded keeps its claim: the next run records it, never posts it again', async () => {
    repository.recordAlertPost.mockRejectedValueOnce(new Error('base caída'))

    await check()

    expect(repository.releasePosts).not.toHaveBeenCalled()
    expect(repository.notePost).toHaveBeenCalledWith(event, 'bot-token', `om-alert:${HIGH}`, '901')
  })

  it('without a security channel nothing is posted and nothing fails, and the alerts stay stored', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({
      ...realRuntimeConfig(),
      discordSecurityChannelId: '',
    }))

    await expect(check()).resolves.toBeUndefined()

    expect(repository.evaluateVisitAlerts).toHaveBeenCalled()
    expect(repository.claimPosts).not.toHaveBeenCalled()
    expect(discord.postToThread).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith(
      'oym-alerts',
      expect.objectContaining({ message: expect.stringContaining('no private channel') }),
    )
  })

  it('without the bot nothing is posted either', async () => {
    discord.isDiscordConfigured.mockReturnValue(false)

    await check()

    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('never throws: not when the robot cannot sign in, the database fails or the claims fail', async () => {
    robot.botSession.mockRejectedValueOnce(new Error('sin robot'))
    await expect(check()).resolves.toBeUndefined()
    expect(repository.evaluateVisitAlerts).not.toHaveBeenCalled()

    repository.evaluateVisitAlerts.mockRejectedValueOnce(new Error('base caída'))
    await expect(check()).resolves.toBeUndefined()

    repository.claimPosts.mockRejectedValueOnce(new Error('base caída'))
    await expect(check()).resolves.toBeUndefined()
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('the robot session is always closed', async () => {
    repository.evaluateVisitAlerts.mockRejectedValueOnce(new Error('base caída'))
    await check()
    expect(robot.endBotSession).toHaveBeenCalledWith(event, 'bot-token')

    robot.endBotSession.mockClear()
    await check()
    expect(robot.endBotSession).toHaveBeenCalledTimes(1)
  })

  it('the request waits its budget whether there are alerts or not: its time says nothing', async () => {
    for (const alerts of [[], [raised(HIGH, AlertSeverity.HIGH)]]) {
      repository.evaluateVisitAlerts.mockResolvedValue(alerts)
      let answered = false
      const request = checkVisitAlerts(event, VISIT).then(() => {
        answered = true
      })
      await vi.advanceTimersByTimeAsync(BUDGET_MS - 1)
      expect(answered).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await request
      expect(answered).toBe(true)
    }
  })

  it('alerts that outlast the budget never hold the request: it answers at the budget and the sweep finishes them', async () => {
    repository.evaluateVisitAlerts.mockReturnValue(new Promise(() => undefined))

    await expect(check()).resolves.toBeUndefined()

    expect(logger.error).toHaveBeenCalledWith(
      'oym-alerts',
      expect.objectContaining({ message: expect.stringContaining('the sweep') }),
    )
  })
})

describe('deliverAlerts', () => {
  it('counts what went out', async () => {
    discord.postToThread.mockRejectedValueOnce(new Error('Discord caído'))

    expect(
      await deliverAlerts(event, 'bot-token', CHANNEL, [
        raised(HIGH, AlertSeverity.HIGH),
        raised(MEDIUM, AlertSeverity.MEDIUM),
      ]),
    ).toBe(1)
    expect(await deliverAlerts(event, 'bot-token', CHANNEL, [])).toBe(0)
  })
})
