/**
 * Makes `event.waitUntil` keep work alive on Vercel. Nitro's Vercel (Node) preset never sets
 * `event.context.waitUntil`, so the work handed to `event.waitUntil` (the alerts of a visit, after its answer went
 * out) could be frozen with the function. This plugin sets it, on every request, to the official `waitUntil` of
 * `@vercel/functions`, which extends the life of the function until the promise settles (up to its
 * `maxDuration`, `nuxt.config.ts`).
 *
 * Outside a Vercel function `@vercel/functions` finds no request context and does nothing; the work, already
 * started, runs on unawaited. A platform that already gave the request its own `waitUntil` keeps it. Handing the
 * work over never fails the request: what Vercel refuses is logged.
 */
import { waitUntil } from '@vercel/functions'
import { logger } from '~/core/logger'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    if (typeof event.context.waitUntil === 'function') return
    event.context.waitUntil = (promise: Promise<unknown>): void => {
      try {
        waitUntil(promise)
      } catch (err) {
        logger.error('after-response', err)
      }
    }
  })
})
