import { describe, expect, it } from 'vitest'
import { formatClock } from './duration'

describe('formatClock', () => {
  it('reads minutes and seconds like a voice note does', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(42)).toBe('0:42')
    expect(formatClock(72)).toBe('1:12')
    expect(formatClock(180)).toBe('3:00')
  })

  it('rounds a fraction of a second', () => {
    expect(formatClock(9.6)).toBe('0:10')
  })
})
