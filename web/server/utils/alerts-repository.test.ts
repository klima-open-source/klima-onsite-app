import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { AlertRule, AlertSeverity } from '~/features/visits/alerts'
import {
  claimPosts,
  evaluateFarmAlerts,
  notePost,
  recordThreadRefusal,
  unpostedAlerts,
} from '~~/server/utils/alerts-repository'

// What the robot's alert functions are sent and how their answers are read. The database is a stand-in; the
// shapes, and what a row the code cannot read does to the others, are the real ones.

const supabase = vi.hoisted(() => ({ supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>() }))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  ...supabase,
}))

// Silenced: the skipped rows log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const event = { context: {} } as unknown as H3Event

function row(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    alert_id: '1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b',
    rule: AlertRule.THEFT,
    severity: AlertSeverity.HIGH,
    person_name: null,
    reporter_name: 'Olivo Técnico',
    project_code: '0054',
    project_name: 'Magangué Occidente',
    opened_at: '2026-11-30T13:12:00.000Z',
    detail: {},
    ...changes,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('unpostedAlerts', () => {
  it('reads each row for itself: one of a rule this code does not know is skipped and logged, the rest go', async () => {
    supabase.supabaseRequest.mockResolvedValue([
      row({ rule: 'placa_repetida' }),
      row({ alert_id: '2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c' }),
    ])

    const alerts = await unpostedAlerts(event, 'bot-token', 50)

    expect(alerts.map((alert) => alert.alertId)).toEqual(['2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c'])
    expect(alerts[0]).toMatchObject({
      personName: null,
      reporterName: 'Olivo Técnico',
      farmLabel: '0054 · Magangué Occidente',
    })
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(supabase.supabaseRequest).toHaveBeenCalledWith(
      event,
      '/rest/v1',
      '/rpc/unposted_om_alerts',
      {
        method: 'POST',
        body: { p_limit: 50 },
        accessToken: 'bot-token',
      },
    )
  })

  it('an alert of no farm has no farm label, and the person it is about', async () => {
    supabase.supabaseRequest.mockResolvedValue([
      row({
        rule: AlertRule.CLOCK,
        person_name: 'Otto Técnico',
        reporter_name: null,
        project_code: null,
        project_name: null,
        opened_at: null,
      }),
    ])

    const [alert] = await unpostedAlerts(event, 'bot-token', 50)

    expect(alert).toMatchObject({
      farmLabel: null,
      personName: 'Otto Técnico',
      openedAt: null,
      detail: null,
    })
  })
})

describe('the claims', () => {
  it('claims for the private channel and says which keys were already posted, with their message', async () => {
    supabase.supabaseRequest.mockResolvedValue([
      { key: 'om-alert:1', message_id: null },
      { key: 'om-resumen:2026-12-01', message_id: '555' },
    ])

    await expect(
      claimPosts(
        event,
        'bot-token',
        ['om-alert:1', 'om-resumen:2026-12-01'],
        '1500000000000000001',
      ),
    ).resolves.toEqual([
      { key: 'om-alert:1', messageId: null },
      { key: 'om-resumen:2026-12-01', messageId: '555' },
    ])
    expect(supabase.supabaseRequest.mock.calls[0]?.[3]?.body).toEqual({
      p_keys: ['om-alert:1', 'om-resumen:2026-12-01'],
      p_channel: '1500000000000000001',
    })
  })

  it('notes the message a claimed post went out as', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)

    await notePost(event, 'bot-token', 'om-alert:1', '901')

    expect(supabase.supabaseRequest.mock.calls[0]?.[2]).toBe('/rpc/note_om_post')
    expect(supabase.supabaseRequest.mock.calls[0]?.[3]?.body).toEqual({
      p_key: 'om-alert:1',
      p_message_id: '901',
    })
  })
})

describe('recordThreadRefusal', () => {
  it('records which thread refused the bot, with what Discord said', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)

    await recordThreadRefusal(
      event,
      'bot-token',
      '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091',
      '1384510618622758952',
      {
        status: 403,
        code: 50001,
      },
    )

    expect(supabase.supabaseRequest.mock.calls[0]?.[2]).toBe('/rpc/record_om_thread_refusal')
    expect(supabase.supabaseRequest.mock.calls[0]?.[3]?.body).toEqual({
      p_project_id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091',
      p_thread_id: '1384510618622758952',
      p_status: 403,
      p_code: 50001,
    })
  })
})

describe('evaluateFarmAlerts', () => {
  it('says how many alerts the farm pass raised and how many points or farms it had to leave out', async () => {
    supabase.supabaseRequest.mockResolvedValue([{ raised: 2, skipped: 1 }])

    await expect(evaluateFarmAlerts(event, 'bot-token')).resolves.toEqual({ raised: 2, skipped: 1 })
  })
})
