import type { H3Event } from 'h3'
import type { UsageReport } from '~/features/usage/types'
import type { User } from '~/types/user'
import type * as UsageRepository from '~~/server/utils/usage-repository'
import { isError } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UsageEvent } from '~/features/usage/events'
import { Platform } from '~/features/usage/types'
import { UserRole } from '~/types/user'
import record from '../usage.post'
import summary from './summary.get'

// Recording how the app is used and reading it back. Supabase is a stand-in;
// the validation, the split of a batch and the reading of the range are real.

const repository = vi.hoisted(() => ({
  saveUsageEvents: vi.fn<typeof UsageRepository.saveUsageEvents>(),
  loadUsageSummary: vi.fn<typeof UsageRepository.loadUsageSummary>(),
  loadUsageByUser: vi.fn<typeof UsageRepository.loadUsageByUser>(),
}))
vi.mock('~~/server/utils/usage-repository', () => repository)

const NOW = new Date('2026-11-30T15:00:00Z')

let body: unknown = null
vi.stubGlobal('readBody', async () => body)

function person(role: UserRole): User {
  return {
    id: `${role}-id`,
    email: `${role}@x.test`,
    name: null,
    role,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function eventAs(role: UserRole, query = '') {
  return {
    path: `/api/usage/summary${query}`,
    node: { req: { url: `/api/usage/summary${query}`, headers: {} } },
    context: { requirePermission: vi.fn(), user: person(role), accessToken: 'token', params: {} },
  } as unknown as H3Event & { context: { requirePermission: ReturnType<typeof vi.fn> } }
}

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

function usage(n: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    sessionId: '00000000-0000-4000-8000-000000009999',
    name: UsageEvent.APP_OPEN,
    props: { online: true },
    occurredAt: '2026-11-30T14:59:00.000Z',
    platform: Platform.ANDROID,
    standalone: true,
    appVersion: 'abc1234',
    ...overrides,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  for (const mock of Object.values(repository)) mock.mockReset()
  repository.saveUsageEvents.mockResolvedValue()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('POST /api/usage', () => {
  it('saves the valid events and counts the ones it left out', async () => {
    const event = eventAs(UserRole.RESIDENT)
    body = {
      events: [
        usage(1),
        usage(2, { props: { online: true, transcript: 'Hoy fundimos' } }),
        usage(3),
      ],
    }

    await expect(record(event)).resolves.toEqual({ saved: 2, dropped: 1 })

    expect(event.context.requirePermission).toHaveBeenCalledWith('usage:write')
    expect(repository.saveUsageEvents).toHaveBeenCalledExactlyOnceWith(event, [usage(1), usage(3)])
  })

  it('answers without an error when no event in the batch is any good', async () => {
    body = { events: [usage(1, { name: 'transcript' }), 'nothing'] }

    await expect(record(eventAs(UserRole.RESIDENT))).resolves.toEqual({ saved: 0, dropped: 2 })
    expect(repository.saveUsageEvents).not.toHaveBeenCalled()
  })

  it.each([
    ['an empty batch', { events: [] }],
    ['a batch over 100', { events: Array.from({ length: 101 }, (_, n) => usage(n)) }],
    ['no batch at all', { pings: [usage(1)] }],
  ])('refuses %s', async (_case, input) => {
    body = input

    expect(await statusOf(record(eventAs(UserRole.RESIDENT)))).toBe(400)
    expect(repository.saveUsageEvents).not.toHaveBeenCalled()
  })
})

describe('GET /api/usage/summary', () => {
  const report: UsageReport = {
    summary: {
      activeUsers: 12,
      installedUsers: 9,
      reportsSent: 40,
      medianSecondsToSend: 95,
      pctSentWithMissing: 25,
      pctInaudibleReviews: 5,
      micDeniedUsers: 1,
      offlineSends: 6,
      installPromptsShown: 8,
      installAccepted: 5,
      reminderOptIns: 7,
    },
    byUser: [],
  }

  it('reads the summary and each resident for the range', async () => {
    const event = eventAs(UserRole.COORDINATOR, '?from=2026-11-24&to=2026-11-30')
    repository.loadUsageSummary.mockResolvedValue(report.summary)
    repository.loadUsageByUser.mockResolvedValue(report.byUser)

    await expect(summary(event)).resolves.toEqual(report)

    expect(event.context.requirePermission).toHaveBeenCalledWith('usage:read')
    const range = { from: '2026-11-24', to: '2026-11-30' }
    expect(repository.loadUsageSummary).toHaveBeenCalledExactlyOnceWith(event, range)
    expect(repository.loadUsageByUser).toHaveBeenCalledExactlyOnceWith(event, range)
  })

  it.each([
    ['no dates', ''],
    ['a date that is not one', '?from=hoy&to=2026-11-30'],
    ['a range that ends before it starts', '?from=2026-11-30&to=2026-11-24'],
    ['a range longer than 92 days', '?from=2026-01-01&to=2026-11-30'],
  ])('refuses %s', async (_case, query) => {
    expect(await statusOf(summary(eventAs(UserRole.COORDINATOR, query)))).toBe(400)
    expect(repository.loadUsageSummary).not.toHaveBeenCalled()
  })
})
