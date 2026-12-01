/**
 * The positions the phone reports each time the app opens, so the board can
 * tell who reached the site first. Pure rules; storage and sending live in
 * `useLocationPings`.
 */
import type { LocationPing } from '~/features/reports/schemas'

/** At most one ping per this many minutes, however often the app is reopened. */
export const PING_INTERVAL_MINUTES = 10
/** A phone that stays offline for days keeps this many, newest first to survive. */
export const MAX_QUEUED_PINGS = 200
/** The most the server accepts in one request. */
export const PINGS_PER_REQUEST = 50

/** How long the app waits for a first reading before giving up on this opening. */
export const MAX_LOCATION_WAIT_MS = 20_000

/** Per person, so the next one to pick up the phone neither sees nor sends them. */
export const PINGS_STORAGE_PREFIX = 'klima:pings:'
export const LAST_PING_STORAGE_PREFIX = 'klima:last-ping:'

/** Whether enough time has passed since the last recorded ping. */
export function shouldPing(lastAt: string | null, now: Date): boolean {
  if (lastAt === null) return true
  const last = Date.parse(lastAt)
  if (Number.isNaN(last)) return true
  return now.getTime() - last >= PING_INTERVAL_MINUTES * 60_000
}

/** Appends a ping, dropping the oldest when the queue is over its cap. */
export function enqueuePing(queue: readonly LocationPing[], ping: LocationPing): LocationPing[] {
  return [...queue, ping].slice(-MAX_QUEUED_PINGS)
}
