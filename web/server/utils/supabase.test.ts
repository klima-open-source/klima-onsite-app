import type { H3Event } from 'h3'
import { createFetch } from 'ofetch'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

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
