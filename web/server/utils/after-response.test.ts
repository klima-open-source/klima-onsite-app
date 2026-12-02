import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { afterResponse } from '~~/server/utils/after-response'

// Work that must never hold a technician's answer: handed to the platform to keep alive, and never able to fail
// the request that started it.

// Silenced: the failure case logs on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('afterResponse', () => {
  it('hands the work to the platform (Nitro: event.waitUntil) and returns at once', async () => {
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>()
    const event = { waitUntil } as unknown as H3Event
    let finish = (): void => undefined
    const work = new Promise<void>((resolve) => {
      finish = resolve
    })

    afterResponse(event, work)

    expect(waitUntil).toHaveBeenCalledTimes(1)
    const kept = waitUntil.mock.calls[0]?.[0]
    finish()
    await expect(kept).resolves.toBeUndefined()
  })

  it('a failure of the work is logged, and what the platform keeps never rejects', async () => {
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>()

    afterResponse({ waitUntil } as unknown as H3Event, Promise.reject(new Error('base caída')))

    await expect(waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined()
    expect(logger.error).toHaveBeenCalledWith('after-response', expect.any(Error))
  })

  it('without a platform to keep it (local, tests) the work still runs, unawaited, with its failures logged', async () => {
    afterResponse({} as unknown as H3Event, Promise.reject(new Error('base caída')))

    await vi.waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith('after-response', expect.any(Error)),
    )
  })
})
