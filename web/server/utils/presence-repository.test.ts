import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { PresenceKind, PresenceOutcome } from '~/features/presence/types'
import { listPresenceFarms, recordPresenceEvents } from '~~/server/utils/presence-repository'

// What the repository sends for farm entries and how it reads the answers. The database's side is
// `supabase/tests/access.sql` (blocks 118–118i).

const supabase = vi.hoisted(() => ({ supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>() }))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  ...supabase,
}))
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const event = { context: { accessToken: 'token-de-la-persona' } } as unknown as H3Event
const FARM = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const DEVICE = '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b'

const entry = (id: string) => ({
  id,
  projectId: FARM,
  kind: PresenceKind.DEPARTURE,
  occurredAt: '2026-12-02T14:40:00.000Z',
  clientOccurredAt: null,
  deviceId: DEVICE,
  accountId: null,
  exitObserved: null,
  radiusM: null,
  mocked: null,
  elapsedMs: null,
  bootCount: null,
  autoTime: null,
})

const A = '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const B = '7b4d3e2f-1a0b-4c9d-8e8f-7a6b5c4d3e2f'
const C = '8c5e4f3a-2b1c-4d0e-9f9a-8b7c6d5e4f3a'

beforeEach(() => {
  supabase.supabaseRequest.mockReset()
  vi.mocked(logger.error).mockClear()
})

describe('recordPresenceEvents', () => {
  it("sends the entries with the person's own session and nothing that names her", async () => {
    supabase.supabaseRequest.mockResolvedValue([{ ordinal: 1, id: A, outcome: 'guardado' }])

    await recordPresenceEvents(event, [entry(A)])

    const [, , path, request] = supabase.supabaseRequest.mock.calls[0] ?? []
    expect(path).toBe('/rpc/record_presence_events')
    expect(request?.accessToken).toBeUndefined()
    expect(request?.body).toEqual({ p_events: [entry(A)] })
  })

  it("answers each entry's outcome in the order it was sent, whatever order the rows come in", async () => {
    supabase.supabaseRequest.mockResolvedValue([
      { ordinal: 3, id: C, outcome: 'sin_terminos' },
      { ordinal: 1, id: A, outcome: 'guardado' },
      { ordinal: 2, id: B, outcome: 'repetido' },
    ])

    await expect(recordPresenceEvents(event, [entry(A), entry(B), entry(C)])).resolves.toEqual([
      PresenceOutcome.STORED,
      PresenceOutcome.DUPLICATE,
      PresenceOutcome.NO_TERMS,
    ])
  })

  it('an answer that does not cover every entry exactly once is «try again later», and logged', async () => {
    for (const answer of [
      [
        { ordinal: 1, id: A, outcome: 'guardado' },
        { ordinal: 1, id: A, outcome: 'guardado' },
      ],
      [{ ordinal: 1, id: A, outcome: 'guardado' }],
    ]) {
      supabase.supabaseRequest.mockResolvedValue(answer)
      await expect(recordPresenceEvents(event, [entry(A), entry(B)])).rejects.toMatchObject({
        statusCode: 500,
        data: { status: 'SERVER_ERROR' },
      })
    }
    expect(logger.error).toHaveBeenCalledTimes(2)
  })
})

describe('listPresenceFarms', () => {
  const row = {
    id: FARM,
    code: '0054',
    name: null,
    latitude: 9.24,
    longitude: -74.75,
    radius_m: 300,
  }

  it('the version is the same for the same catalog and changes with it', async () => {
    supabase.supabaseRequest.mockResolvedValue([row])
    const first = await listPresenceFarms(event)
    const again = await listPresenceFarms(event)
    expect(first.version).toMatch(/^[0-9a-f]{64}$/)
    expect(again.version).toBe(first.version)

    supabase.supabaseRequest.mockResolvedValue([{ ...row, name: 'Magangué Occidente' }])
    expect((await listPresenceFarms(event)).version).not.toBe(first.version)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a catalog that reaches the cap may be a cut one: it is served, and logged', async () => {
    supabase.supabaseRequest.mockResolvedValue(Array.from({ length: 999 }, () => row))
    await listPresenceFarms(event)
    expect(logger.error).not.toHaveBeenCalled()

    supabase.supabaseRequest.mockResolvedValue(Array.from({ length: 1000 }, () => row))
    await expect(listPresenceFarms(event)).resolves.toMatchObject({ farms: expect.any(Array) })
    expect(logger.error).toHaveBeenCalledWith('presence', expect.any(Error))
  })
})
