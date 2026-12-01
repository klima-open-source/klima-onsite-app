import type { H3Event } from 'h3'
import { createFetch } from 'ofetch'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  deleteMessage,
  DiscordEdit,
  editMessage,
  messageNonce,
  postToThread,
  threadRefusal,
} from './discord'

// Silenced: the failure case logs on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

afterEach(() => {
  vi.restoreAllMocks()
})

describe('messageNonce', () => {
  it('is the same for the same message, so a retry is recognised', () => {
    expect(messageNonce('report-1:0')).toBe(messageNonce('report-1:0'))
  })

  it('differs between messages, and fits what Discord accepts', () => {
    expect(messageNonce('report-1:0')).not.toBe(messageNonce('report-1:10'))
    expect(messageNonce('report-1:0').length).toBeLessThanOrEqual(25)
  })
})

/** A server that never answers: the request only ends when its signal gives up, as `fetch` does. */
function neverAnswers(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal
    if (signal?.aborted) reject(signal.reason)
    signal?.addEventListener('abort', () => reject(signal.reason))
  })
}

describe('postToThread', () => {
  it('gives up on a Discord that does not answer, as a try-again-later error', async () => {
    vi.stubGlobal('$fetch', createFetch({ fetch: neverAnswers }))
    // The budget the call asks for is recorded; the test waits a millisecond, not the budget.
    const budgets: number[] = []
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      budgets.push(ms)
      return timeout(1)
    })

    await expect(
      postToThread({ context: {} } as H3Event, '1300000000000000001', 'Reporte', [], 'key'),
    ).rejects.toMatchObject({ statusCode: 500, data: { status: 'SERVER_ERROR' } })
    // Well inside the function's 300 s, with room for the rest of the publish.
    expect(budgets).toEqual([expect.any(Number)])
    expect(budgets[0]).toBeGreaterThan(0)
    expect(budgets[0]).toBeLessThanOrEqual(30_000)
  })
})

/** A Discord that answers every request with `status` and `body`, and keeps what it was sent. */
function answers(status: number, body: unknown = {}) {
  const sent: Array<{ url: string; method: string; body: unknown }> = []
  vi.stubGlobal(
    '$fetch',
    createFetch({
      fetch: async (input, init) => {
        sent.push({
          url: String(input),
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
        })
        return new Response(status === 204 ? null : JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        })
      },
    }),
  )
  return sent
}

const EVENT = { context: {} } as H3Event
const THREAD = '1300000000000000001'
const MESSAGE = '1500000000000000001'

describe('postToThread', () => {
  it('says what the message holds: a retry may get back one posted before', async () => {
    answers(200, { id: MESSAGE, content: 'Lo que ya decía' })

    await expect(postToThread(EVENT, THREAD, 'Lo nuevo', [], 'day:p:2026-11-30')).resolves.toEqual({
      id: MESSAGE,
      content: 'Lo que ya decía',
    })
  })
})

describe('threadRefusal', () => {
  /** What postToThread threw when Discord answered `status` with `body`. */
  async function refusedWith(status: number, body: unknown): Promise<unknown> {
    answers(status, body)
    return postToThread(EVENT, THREAD, 'Reporte', [], 'key').then(
      () => null,
      (err: unknown) => err,
    )
  }

  it('tells a thread the bot cannot post in, with what Discord said', async () => {
    const missingAccess = await refusedWith(403, { message: 'Missing Access', code: 50001 })
    expect(missingAccess).toMatchObject({ data: { status: 'SERVER_ERROR' } })
    expect(threadRefusal(missingAccess)).toEqual({ status: 403, code: 50001 })

    const noPermission = await refusedWith(403, { message: 'Missing Permissions', code: 50013 })
    expect(threadRefusal(noPermission)).toEqual({ status: 403, code: 50013 })

    const unknownChannel = await refusedWith(404, { message: 'Unknown Channel', code: 10003 })
    expect(threadRefusal(unknownChannel)).toEqual({ status: 404, code: 10003 })
  })

  it('a 403 or 404 without one of those codes is not a refusal: the post is tried again', async () => {
    // A bare refusal, as from something in front of Discord, or one Discord words otherwise.
    expect(threadRefusal(await refusedWith(403, 'no es JSON'))).toBeNull()
    expect(threadRefusal(await refusedWith(403, { message: 'Forbidden' }))).toBeNull()
    expect(
      threadRefusal(await refusedWith(403, { message: 'Cannot send messages', code: 50007 })),
    ).toBeNull()
    expect(threadRefusal(await refusedWith(404, { message: 'Not Found' }))).toBeNull()
    // Unknown Channel only counts as a 404, and Missing Access only as a 403.
    expect(
      threadRefusal(await refusedWith(403, { message: 'Unknown Channel', code: 10003 })),
    ).toBeNull()
    expect(
      threadRefusal(await refusedWith(404, { message: 'Missing Access', code: 50001 })),
    ).toBeNull()
  })

  it('a moment of trouble is not a refusal: the post is tried again', async () => {
    expect(threadRefusal(await refusedWith(500, { message: 'Internal Server Error' }))).toBeNull()
    expect(
      threadRefusal(await refusedWith(429, { message: 'You are being rate limited.' })),
    ).toBeNull()
    expect(
      threadRefusal(await refusedWith(400, { message: 'Invalid Form Body', code: 50035 })),
    ).toBeNull()
    expect(threadRefusal(new Error('nada que ver'))).toBeNull()
    expect(threadRefusal('nada')).toBeNull()
  })

  it("an edit is never one: a message gone or not the bot's has its own answer", async () => {
    answers(500, { message: 'Internal Server Error' })
    const failedEdit = await editMessage(EVENT, THREAD, MESSAGE, 'Hola').then(
      () => null,
      (err: unknown) => err,
    )
    expect(threadRefusal(failedEdit)).toBeNull()
  })
})

describe('editMessage', () => {
  it('rewrites the message with PATCH, mentioning nobody', async () => {
    const sent = answers(200, { id: MESSAGE, content: 'Hola @everyone' })

    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola @everyone')).resolves.toBe(
      DiscordEdit.EDITED,
    )
    expect(sent).toEqual([
      {
        url: `https://discord.test/api/v10/channels/${THREAD}/messages/${MESSAGE}`,
        method: 'PATCH',
        body: { content: 'Hola @everyone', allowed_mentions: { parse: [] } },
      },
    ])
  })

  it('says the message is gone when Discord no longer has it', async () => {
    answers(404, { message: 'Unknown Message', code: 10008 })

    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola')).resolves.toBe(DiscordEdit.GONE)
  })

  it('says the message cannot be edited in an archived thread', async () => {
    answers(400, { message: 'Thread is archived', code: 50083 })

    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola')).resolves.toBe(DiscordEdit.UNEDITABLE)
  })

  it('says the message cannot be edited when it is not the bot’s', async () => {
    answers(403, { message: 'Cannot edit a message authored by another user', code: 50005 })

    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola')).resolves.toBe(DiscordEdit.UNEDITABLE)
  })

  it('takes any other refusal as try again later', async () => {
    answers(400, { message: 'Invalid Form Body', code: 50035 })
    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola')).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })

    answers(400, 'no es JSON')
    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola')).rejects.toMatchObject({
      data: { status: 'SERVER_ERROR' },
    })
  })

  it('anything else is a try-again-later error', async () => {
    answers(500, { message: 'Internal Server Error' })

    await expect(editMessage(EVENT, THREAD, MESSAGE, 'Hola')).rejects.toMatchObject({
      statusCode: 500,
      data: { status: 'SERVER_ERROR' },
    })
  })
})

describe('deleteMessage', () => {
  it('removes a message of its own', async () => {
    const sent = answers(204)

    await deleteMessage(EVENT, THREAD, MESSAGE)

    expect(sent.map((request) => `${request.method} ${request.url}`)).toEqual([
      `DELETE https://discord.test/api/v10/channels/${THREAD}/messages/${MESSAGE}`,
    ])
  })

  it('never fails the publish it is cleaning up after', async () => {
    answers(500, { message: 'Internal Server Error' })

    await expect(deleteMessage(EVENT, THREAD, MESSAGE)).resolves.toBeUndefined()
  })
})
