import type { LocationPing } from './schemas'
import { describe, expect, it } from 'vitest'
import { enqueuePing, MAX_QUEUED_PINGS, shouldPing } from './pings'

const NOW = new Date('2026-03-02T15:00:00.000Z')
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

const ping = (n: number): LocationPing => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  latitude: 9,
  longitude: -74,
  accuracyM: 10,
  capturedAt: new Date(NOW.getTime() + n * 1000).toISOString(),
})

describe('shouldPing', () => {
  it('pings when there is no earlier one', () => {
    expect(shouldPing(null, NOW)).toBe(true)
  })

  it('waits out the interval', () => {
    expect(shouldPing(minutesAgo(9), NOW)).toBe(false)
    expect(shouldPing(minutesAgo(10), NOW)).toBe(true)
  })

  it('pings again when the stored time is unreadable', () => {
    expect(shouldPing('nonsense', NOW)).toBe(true)
  })
})

describe('enqueuePing', () => {
  it('appends in order', () => {
    expect(enqueuePing([ping(1)], ping(2)).map((p) => p.id)).toEqual([ping(1).id, ping(2).id])
  })

  it('drops the oldest past the cap', () => {
    const full = Array.from({ length: MAX_QUEUED_PINGS }, (_, i) => ping(i))
    const next = enqueuePing(full, ping(MAX_QUEUED_PINGS))
    expect(next).toHaveLength(MAX_QUEUED_PINGS)
    expect(next[0]).toEqual(ping(1))
    expect(next.at(-1)).toEqual(ping(MAX_QUEUED_PINGS))
  })
})
