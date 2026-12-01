/**
 * How a scheduled job proves it is the scheduler. Cron routes sit outside
 * `/api`, so no session ever reaches them: Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`, and every route under
 * `server/routes/cron/` checks it itself with `isScheduler`.
 */
import type { H3Event } from 'h3'
import { createHash, timingSafeEqual } from 'node:crypto'

/** Hashed first, so the comparison takes as long whatever was sent, even its length. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(given), digest(expected))
}

export function isScheduler(event: H3Event): boolean {
  const { cronSecret } = useRuntimeConfig(event)
  // Not configured means nobody gets in, never everybody.
  if (!cronSecret) return false
  return sameSecret(getRequestHeader(event, 'authorization') ?? '', `Bearer ${cronSecret}`)
}
