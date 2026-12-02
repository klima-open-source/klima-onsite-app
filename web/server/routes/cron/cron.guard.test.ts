/// <reference types="vite/client" />
import type { H3Event } from 'h3'
import { isError } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReportMoment } from '~/features/reports/types'

/**
 * Cron routes sit outside `/api`, so `endpoints.guard.test.ts` never sees them,
 * and no session reaches them: the shared secret is their only door. Every
 * handler here must refuse a request that lacks it, carries a wrong one, or
 * arrives when no secret is configured at all — and say nothing about which.
 */

// Test files are left out of the import itself: importing one would run its suite here.
const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'], { eager: true }) as Record<
  string,
  { default?: unknown }
>
const found = Object.entries(modules)

const SECRET = 'cron-test-secret'

function requestWith(authorization: string | undefined): H3Event {
  return {
    node: { req: { headers: authorization === undefined ? {} : { authorization } } },
    // A moment the reminders route accepts: only the secret is missing.
    context: { params: { moment: ReportMoment.MORNING } },
  } as unknown as H3Event
}

async function refusal(module: { default?: unknown }, event: H3Event): Promise<unknown> {
  const handler = module.default as (event: H3Event) => unknown
  try {
    await handler(event)
  } catch (err) {
    return err
  }
  return null
}

function expectBareUnauthorized(err: unknown): void {
  expect(isError(err)).toBe(true)
  if (!isError(err)) return
  expect(err.statusCode).toBe(401)
  // The `{ status, message }` body of every endpoint, and nothing about why.
  expect(err.data).toEqual({ status: 'UNAUTHORIZED', message: expect.any(String) })
  expect(JSON.stringify(err.data)).not.toMatch(/secret|secreto|bearer|token/i)
}

const realRuntimeConfig = useRuntimeConfig

// Not `unstubAllGlobals`: that would also remove the h3 helpers the setup file installs.
afterEach(() => {
  vi.stubGlobal('useRuntimeConfig', realRuntimeConfig)
})

describe('every cron route authenticates the scheduler', () => {
  it('finds the cron modules at all', () => {
    expect(found.length).toBeGreaterThan(0)
  })

  it('covers the daily read of Solarverso, both reminders and the O&M sweep', () => {
    expect(found.map(([path]) => path)).toEqual(
      expect.arrayContaining([
        './solarverso.get.ts',
        './reminders/[moment].get.ts',
        './office-reminders.get.ts',
        './oym-sweep.get.ts',
      ]),
    )
  })

  it.each(found)('%s refuses a request without the secret', async (_path, module) => {
    expectBareUnauthorized(await refusal(module, requestWith(undefined)))
  })

  it.each(found)('%s refuses a request with the wrong secret', async (_path, module) => {
    expectBareUnauthorized(await refusal(module, requestWith('Bearer otro-secreto')))
    expectBareUnauthorized(await refusal(module, requestWith(SECRET)))
  })

  it.each(found)('%s refuses everybody when no secret is configured', async (_path, module) => {
    vi.stubGlobal('useRuntimeConfig', () => ({ cronSecret: '' }))

    expectBareUnauthorized(await refusal(module, requestWith('Bearer ')))
    expectBareUnauthorized(await refusal(module, requestWith(undefined)))
  })
})
