import type { H3Event } from 'h3'
import type { NitroApp } from 'nitropack'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The plugin that makes `event.waitUntil` keep work alive on Vercel: Nitro's Vercel preset does not wire the
// platform's own `waitUntil`, so this does, from the official `@vercel/functions`. The package itself is a stand-in.

const vercel = vi.hoisted(() => ({ waitUntil: vi.fn<(promise: Promise<unknown>) => void>() }))
vi.mock('@vercel/functions', () => vercel)

type RequestHook = (event: H3Event) => void
let onRequest: RequestHook | undefined

beforeAll(async () => {
  // Nitro auto-imports `defineNitroPlugin`; outside a build it is the identity.
  vi.stubGlobal('defineNitroPlugin', (plugin: (nitroApp: NitroApp) => void) => plugin)
  const { default: plugin } = await import('./vercel-wait-until')
  const nitroApp = {
    hooks: {
      hook: (name: string, handler: RequestHook) => {
        if (name === 'request') onRequest = handler
      },
    },
  } as unknown as NitroApp
  plugin(nitroApp)
})

beforeEach(() => {
  vercel.waitUntil.mockClear()
})

describe('the waitUntil plugin', () => {
  it('registers, on every request, a waitUntil that hands the work to Vercel', () => {
    expect(onRequest).toBeDefined()
    const event = { context: {} } as unknown as H3Event
    onRequest?.(event)

    const work = Promise.resolve()
    const waitUntil: unknown = event.context.waitUntil
    expect(typeof waitUntil).toBe('function')
    if (typeof waitUntil === 'function') waitUntil(work)

    expect(vercel.waitUntil).toHaveBeenCalledWith(work)
  })

  it('never replaces a waitUntil the platform already gave the request', () => {
    const own = vi.fn()
    const event = { context: { waitUntil: own } } as unknown as H3Event
    onRequest?.(event)

    expect(event.context.waitUntil).toBe(own)
  })

  it('a Vercel that refuses the work (outside a function) never fails the request', () => {
    vercel.waitUntil.mockImplementationOnce(() => {
      throw new TypeError('no context')
    })
    const event = { context: {} } as unknown as H3Event
    onRequest?.(event)

    const waitUntil: unknown = event.context.waitUntil
    expect(() => {
      if (typeof waitUntil === 'function') waitUntil(Promise.resolve())
    }).not.toThrow()
  })
})
