/**
 * Work that must never hold an answer: started now, kept alive by the platform after the response went out, and
 * never able to fail the request that started it.
 *
 * Nitro gives every request `event.waitUntil`; on Vercel it reaches the platform's own `waitUntil` through
 * `server/plugins/vercel-wait-until.ts`, so the function lives until the work ends. Where no platform keeps it
 * (local development, tests, a mocked event) the work simply runs on, unawaited. Either way a failure is logged
 * here, and the promise handed to the platform never rejects.
 */
import type { H3Event } from 'h3'
import { logger } from '~/core/logger'

export function afterResponse(event: H3Event, work: Promise<unknown>): void {
  const settled = work.then(
    () => undefined,
    (err: unknown) => {
      logger.error('after-response', err)
    },
  )
  if (typeof event.waitUntil === 'function') event.waitUntil(settled)
}
