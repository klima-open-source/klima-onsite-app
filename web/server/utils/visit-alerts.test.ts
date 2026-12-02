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
// are stand-ins; the claiming, the order, what is given back and what is never in the technician's way are real.

const repository = vi.hoisted(() => ({
  evaluateVisitAlerts: vi.fn<typeof Repository.evaluateVisitAlerts>(),
  claimPosts: vi.fn<typeof Repository.claimPosts>(),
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
const VISIT = '6a3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e'
const HIGH = '1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b'
const MEDIUM = '2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c'

const event = { context: {} } as unknown as H3Event

function raised(alertId: string, severity: AlertSeverity, rule = AlertRule.MOCKED): RaisedAlert {
  return {
    alertId,
    rule,
    severity,
    technicianName: 'Olivo Técnico',
    reporterName: null,
    farmLabel: '0054 · Magangué Occidente',
    openedAt: '2026-11-30T13:12:00.000Z',
    detail: alertDetailOf(rule, { count: severity === AlertSeverity.HIGH ? 2 : 1 }),
  }
}

const realRuntimeConfig = useRuntimeConfig

beforeEach(() => {
  vi.clearAllMocks()
  robot.botSession.mockResolvedValue('bot-token')
  robot.endBotSession.mockResolvedValue()
  discord.isDiscordConfigured.mockReturnValue(true)
  repository.evaluateVisitAlerts.mockResolvedValue([
    raised(HIGH, AlertSeverity.HIGH),
    raised(MEDIUM, AlertSeverity.MEDIUM),
  ])
  repository.claimPosts.mockImplementation(async (_event, _token, keys) => [...keys])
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
  vi.stubGlobal('useRuntimeConfig', realRuntimeConfig)
})

describe('checkVisitAlerts', () => {
  it('only alta and media are posted, each once, to the private channel with its own key', async () => {
    await checkVisitAlerts(event, VISIT)

    expect(repository.evaluateVisitAlerts).toHaveBeenCalledWith(event, 'bot-token', VISIT)
    expect(repository.claimPosts).toHaveBeenCalledWith(event, 'bot-token', [
      `om-alert:${HIGH}`,
      `om-alert:${MEDIUM}`,
    ])
    expect(discord.postToThread).toHaveBeenCalledTimes(2)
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

  it('an alert another run claimed, or already posted, is not posted again', async () => {
    repository.claimPosts.mockResolvedValue([`om-alert:${MEDIUM}`])

    await checkVisitAlerts(event, VISIT)

    expect(discord.postToThread).toHaveBeenCalledTimes(1)
    expect(discord.postToThread.mock.calls[0]?.[4]).toBe(`om-alert:${MEDIUM}`)
  })

  it('a post that came out twice keeps the first one recorded and deletes the stray', async () => {
    repository.recordAlertPost.mockResolvedValue('777')

    await checkVisitAlerts(event, VISIT)

    expect(discord.deleteMessage).toHaveBeenCalledWith(event, CHANNEL, '901')
    expect(discord.deleteMessage).toHaveBeenCalledWith(event, CHANNEL, '902')
  })

  it('a post that fails is given back for the next run, and the others still go', async () => {
    discord.postToThread.mockRejectedValueOnce(new Error('Discord caído'))

    await checkVisitAlerts(event, VISIT)

    expect(repository.releasePosts).toHaveBeenCalledWith(event, 'bot-token', [`om-alert:${HIGH}`])
    expect(repository.recordAlertPost).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith('oym-alerts', expect.any(Error))
  })

  it('without a security channel nothing is posted and nothing fails, and the alerts stay stored', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({
      ...realRuntimeConfig(),
      discordSecurityChannelId: '',
    }))

    await expect(checkVisitAlerts(event, VISIT)).resolves.toBeUndefined()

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

    await checkVisitAlerts(event, VISIT)

    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('never throws: not when the robot cannot sign in, the database fails or the claims fail', async () => {
    robot.botSession.mockRejectedValueOnce(new Error('sin robot'))
    await expect(checkVisitAlerts(event, VISIT)).resolves.toBeUndefined()
    expect(repository.evaluateVisitAlerts).not.toHaveBeenCalled()

    repository.evaluateVisitAlerts.mockRejectedValueOnce(new Error('base caída'))
    await expect(checkVisitAlerts(event, VISIT)).resolves.toBeUndefined()

    repository.claimPosts.mockRejectedValueOnce(new Error('base caída'))
    await expect(checkVisitAlerts(event, VISIT)).resolves.toBeUndefined()
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('the robot session is always closed', async () => {
    repository.evaluateVisitAlerts.mockRejectedValueOnce(new Error('base caída'))
    await checkVisitAlerts(event, VISIT)
    expect(robot.endBotSession).toHaveBeenCalledWith(event, 'bot-token')

    robot.endBotSession.mockClear()
    await checkVisitAlerts(event, VISIT)
    expect(robot.endBotSession).toHaveBeenCalledTimes(1)
  })

  it('nothing to post signs the robot in only to evaluate', async () => {
    repository.evaluateVisitAlerts.mockResolvedValue([])

    await checkVisitAlerts(event, VISIT)

    expect(repository.claimPosts).not.toHaveBeenCalled()
    expect(robot.endBotSession).toHaveBeenCalledTimes(1)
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
