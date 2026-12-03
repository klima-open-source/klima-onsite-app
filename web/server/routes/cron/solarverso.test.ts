import type { H3Event } from 'h3'
import type * as ReminderBot from '~~/server/utils/reminder-bot'
import type * as SyncSolarverso from '~~/server/utils/sync-solarverso'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import solarverso from './solarverso.get'

// The job runs as the reminders robot and always closes that session.

const { botSession, endBotSession } = vi.hoisted(() => ({
  botSession: vi.fn<typeof ReminderBot.botSession>(),
  endBotSession: vi.fn<typeof ReminderBot.endBotSession>(),
}))
vi.mock('~~/server/utils/reminder-bot', () => ({ botSession, endBotSession }))

const { syncSolarverso } = vi.hoisted(() => ({
  syncSolarverso: vi.fn<typeof SyncSolarverso.syncSolarverso>(),
}))
vi.mock('~~/server/utils/sync-solarverso', () => ({ syncSolarverso }))

// Solarverso counts as configured; the guard in the route is what this file checks.
vi.mock('~~/server/utils/solarverso', () => ({ isSolarversoConfigured: () => true }))

/** Matches `cronSecret` in vitest.setup.ts. */
const SECRET = 'cron-test-secret'
let headers: Record<string, string> = {}
vi.stubGlobal('getRequestHeader', (_event: H3Event, name: string) => headers[name.toLowerCase()])

const event = { context: { params: {} } } as unknown as H3Event

beforeEach(() => {
  headers = { authorization: `Bearer ${SECRET}` }
  for (const mock of [botSession, endBotSession, syncSolarverso]) mock.mockReset()
  botSession.mockResolvedValue('bot-token')
  endBotSession.mockResolvedValue()
})

describe('GET /cron/solarverso', () => {
  it('reads Solarverso as the robot and closes its session', async () => {
    syncSolarverso.mockResolvedValue({ updated: 3, added: 1, farms: { updated: 4, added: 0 } })

    expect(await solarverso(event)).toEqual({ updated: 3, added: 1, farms: { updated: 4, added: 0 } })
    expect(syncSolarverso).toHaveBeenCalledWith(event, 'bot-token', true)
    expect(endBotSession).toHaveBeenCalledWith(event, 'bot-token')
  })

  it('closes the session and passes the failure on when Solarverso does not answer', async () => {
    syncSolarverso.mockRejectedValue(Object.assign(new Error('bad gateway'), { statusCode: 502 }))

    await expect(solarverso(event)).rejects.toMatchObject({ statusCode: 502 })
    expect(endBotSession).toHaveBeenCalledWith(event, 'bot-token')
  })

  it('does not even sign the robot in without the secret', async () => {
    headers = {}

    await expect(solarverso(event)).rejects.toMatchObject({ statusCode: 401 })
    expect(botSession).not.toHaveBeenCalled()
    expect(syncSolarverso).not.toHaveBeenCalled()
  })
})
