import type { H3Event } from 'h3'
import { createFetch } from 'ofetch'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  databaseRefusal,
  isMissingColumn,
  isMissingFunction,
  SupabaseApi,
  supabaseRequest,
} from '~~/server/utils/supabase'

// A call to Supabase that never answers must end on its own, and end as "try
// again later": the phone keeps the report queued, and the post is retried.

// Silenced: the failure case logs on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const event = { context: { accessToken: 'user-test-token' } } as unknown as H3Event

/** A server that never answers: the request only ends when its signal gives up, as `fetch` does. */
function neverAnswers(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal
    if (signal?.aborted) reject(signal.reason)
    signal?.addEventListener('abort', () => reject(signal.reason))
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('supabaseRequest', () => {
  it.each([
    ['a read', {}],
    ['a write', { method: 'POST', body: { p_report_id: 'report-1' } }],
  ] as const)(
    'gives up on %s Supabase does not answer, as a try-again-later error',
    async (_name, request) => {
      vi.stubGlobal('$fetch', createFetch({ fetch: neverAnswers }))
      // The budget the call asks for is recorded; the test waits a millisecond, not the budget.
      const budgets: number[] = []
      const timeout = AbortSignal.timeout.bind(AbortSignal)
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        budgets.push(ms)
        return timeout(1)
      })

      await expect(
        supabaseRequest(event, SupabaseApi.REST, '/reports', request),
      ).rejects.toMatchObject({
        statusCode: 500,
        data: {
          status: 'SERVER_ERROR',
          message: 'No pudimos guardar en este momento. Se reintentará.',
        },
      })
      // One budget for the whole call, ofetch's own retry of a read included.
      expect(budgets).toEqual([expect.any(Number)])
      expect(budgets[0]).toBeGreaterThan(0)
      expect(budgets[0]).toBeLessThanOrEqual(30_000)
    },
  )
})

describe('isMissingColumn', () => {
  it('tells a column the database does not have yet from any other refusal', async () => {
    const answering = (status: number, body: unknown) =>
      createFetch({ fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }) })
    const refusal = async (status: number, body: unknown) => {
      try {
        await answering(status, body)('https://supabase.test/rest/v1/projects')
      } catch (err) {
        return err
      }
      return null
    }

    expect(isMissingColumn(await refusal(400, { code: '42703', message: 'column reports.report_type does not exist' }))).toBe(true)
    expect(isMissingColumn(await refusal(400, { code: 'PGRST204', message: 'Could not find the column' }))).toBe(true)
    expect(isMissingColumn(await refusal(400, { code: '22P02', message: 'invalid input value for enum' }))).toBe(false)
    expect(isMissingColumn(await refusal(403, { code: '42501', message: 'permission denied' }))).toBe(false)
    expect(isMissingColumn(new Error('42703'))).toBe(false)
  })
})

async function refusalOf(status: number, body: unknown): Promise<unknown> {
  const answering = createFetch({
    fetch: async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  })
  try {
    await answering('https://supabase.test/rest/v1/rpc/my_role')
  } catch (err) {
    return err
  }
  return null
}

describe('isMissingFunction', () => {
  it('tells a function the database does not have yet from any other refusal', async () => {
    expect(isMissingFunction(await refusalOf(404, { code: 'PGRST202', message: 'Could not find the function' }))).toBe(true)
    expect(isMissingFunction(await refusalOf(404, { code: '42883', message: 'function does not exist' }))).toBe(true)
    expect(isMissingFunction(await refusalOf(403, { code: '42501', message: 'permission denied' }))).toBe(false)
    expect(isMissingFunction(await refusalOf(500, { code: 'PGRST000', message: 'down' }))).toBe(false)
    expect(isMissingFunction(new Error('PGRST202'))).toBe(false)
  })
})

describe('databaseRefusal', () => {
  it('reads the SQLSTATE and the message a function raised itself', async () => {
    expect(
      databaseRefusal(await refusalOf(400, { code: '22023', message: 'Esa solicitud ya se decidió.' })),
    ).toEqual({ code: '22023', message: 'Esa solicitud ya se decidió.' })
    expect(
      databaseRefusal(await refusalOf(403, { code: '42501', message: 'No puedes decidir esa solicitud.' })),
    ).toEqual({ code: '42501', message: 'No puedes decidir esa solicitud.' })
  })

  it('says nothing about what is not a refusal of the database', async () => {
    expect(databaseRefusal(await refusalOf(500, { message: 'boom' }))).toBeNull()
    expect(databaseRefusal(await refusalOf(400, { code: 22023, message: 'a number' }))).toBeNull()
    expect(databaseRefusal(new Error('22023'))).toBeNull()
  })
})
