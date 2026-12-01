import type { H3Event } from 'h3'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import save from './push-subscriptions.post'

// Saving a phone's subscription. The database is a stand-in: which call the
// request ends in, and what it refuses, are the real ones.

const repository = vi.hoisted(() => ({
  savePushSubscription: vi.fn<typeof ReportsRepository.savePushSubscription>(),
  replacePushSubscription: vi.fn<typeof ReportsRepository.replacePushSubscription>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

let body: unknown = null
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('setResponseStatus', vi.fn())

const PHONE = {
  endpoint: 'https://push.test/nueva',
  keys: { p256dh: 'llave-nueva', auth: 'auth-nueva' },
}

function event() {
  return { context: { requirePermission: vi.fn(), params: {} } } as unknown as H3Event
}

async function post(sent: unknown) {
  body = sent
  try {
    await save(event())
    return 204
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

beforeEach(() => {
  repository.savePushSubscription.mockReset().mockResolvedValue()
  repository.replacePushSubscription.mockReset().mockResolvedValue()
})

describe('POST /api/push-subscriptions', () => {
  it('saves the subscription of a phone that turned reminders on', async () => {
    expect(await post(PHONE)).toBe(204)

    expect(repository.savePushSubscription).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      PHONE,
    )
    expect(repository.replacePushSubscription).not.toHaveBeenCalled()
  })

  it('puts one the browser renewed in place of the old one it names', async () => {
    expect(await post({ ...PHONE, replaces: 'https://push.test/vieja' })).toBe(204)

    expect(repository.replacePushSubscription).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      'https://push.test/vieja',
      PHONE,
    )
    expect(repository.savePushSubscription).not.toHaveBeenCalled()
  })

  it('refuses an old address that is not a push service’s', async () => {
    expect(await post({ ...PHONE, replaces: 'http://push.test/vieja' })).toBe(400)
    expect(await post({ ...PHONE, replaces: '' })).toBe(400)

    expect(repository.replacePushSubscription).not.toHaveBeenCalled()
    expect(repository.savePushSubscription).not.toHaveBeenCalled()
  })
})
