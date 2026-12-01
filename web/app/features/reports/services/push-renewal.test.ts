import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renewPushSubscription } from '~/features/reports/services/push-renewal'

// What the service worker does when the browser renews a phone's subscription.
// The browser's push manager and the network are stand-ins.

const { ofetch } = vi.hoisted(() => ({ ofetch: vi.fn() }))
vi.mock('ofetch', () => ({ ofetch }))

const KEY = new Uint8Array([4, 1, 2, 3]).buffer

function subscription(name: string, applicationServerKey: ArrayBuffer | null = KEY) {
  return {
    endpoint: `https://push.test/${name}`,
    options: { applicationServerKey, userVisibleOnly: true },
    toJSON: () => ({
      endpoint: `https://push.test/${name}`,
      keys: { p256dh: `llave-${name}`, auth: `auth-${name}` },
    }),
  } as unknown as PushSubscription
}

const subscribe = vi.fn<PushManager['subscribe']>()
const pushManager = { subscribe } as unknown as PushManager

beforeEach(() => {
  ofetch.mockReset().mockResolvedValue(null)
  subscribe.mockReset()
})

describe('renewPushSubscription', () => {
  it('sends the new subscription with the old one’s address, so the server swaps them', async () => {
    await renewPushSubscription(pushManager, subscription('vieja'), subscription('nueva'))

    expect(subscribe).not.toHaveBeenCalled()
    expect(ofetch).toHaveBeenCalledExactlyOnceWith('/api/push-subscriptions', {
      method: 'POST',
      credentials: 'same-origin',
      body: {
        endpoint: 'https://push.test/nueva',
        keys: { p256dh: 'llave-nueva', auth: 'auth-nueva' },
        replaces: 'https://push.test/vieja',
      },
    })
  })

  it('subscribes again with the same key when the browser gave no new one', async () => {
    subscribe.mockResolvedValue(subscription('otra'))

    await renewPushSubscription(pushManager, subscription('vieja'), null)

    expect(subscribe).toHaveBeenCalledExactlyOnceWith({
      userVisibleOnly: true,
      applicationServerKey: KEY,
    })
    expect(ofetch).toHaveBeenCalledWith(
      '/api/push-subscriptions',
      expect.objectContaining({
        body: expect.objectContaining({
          endpoint: 'https://push.test/otra',
          replaces: 'https://push.test/vieja',
        }),
      }),
    )
  })

  it('sends nothing without the old one: nothing would prove whose the new one is', async () => {
    await renewPushSubscription(pushManager, null, subscription('nueva'))

    expect(ofetch).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('sends nothing when it cannot subscribe again', async () => {
    await renewPushSubscription(pushManager, subscription('vieja', null), null)

    expect(subscribe).not.toHaveBeenCalled()
    expect(ofetch).not.toHaveBeenCalled()
  })
})
