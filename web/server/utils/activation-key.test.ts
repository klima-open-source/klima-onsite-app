import { describe, expect, it } from 'vitest'
import { newActivationKey } from './activation-key'
import { normalizeActivationKey } from '~/features/auth/activation-key'

describe('newActivationKey', () => {
  it('is eight digits, as the shared format says', () => {
    for (let i = 0; i < 300; i++) {
      const key = newActivationKey()
      expect(key).toMatch(/^[0-9]{8}$/)
      expect(normalizeActivationKey(key)).toBe(key)
    }
  })

  it('hardly repeats, and every position uses every digit (no digit is favoured)', () => {
    const keys = Array.from({ length: 4000 }, () => newActivationKey())
    // 4000 draws out of 10^8 collide about once in twelve runs (the birthday bound): a few repeats are chance, many are a bug.
    expect(new Set(keys).size).toBeGreaterThan(3990)
    for (let position = 0; position < 8; position++) {
      const seen = new Map<string, number>()
      for (const key of keys) seen.set(key[position]!, (seen.get(key[position]!) ?? 0) + 1)
      expect([...seen.keys()].sort().join('')).toBe('0123456789')
      // 400 expected for each; a fair draw stays well inside this band, a modulo-biased one would not be 10-sided at all.
      for (const count of seen.values()) expect(count).toBeGreaterThan(300)
    }
  })

  it('keeps no leading zero out: a key may start with 0, and keeps it', () => {
    expect(Array.from({ length: 2000 }, () => newActivationKey()).some((key) => key.startsWith('0'))).toBe(true)
  })
})
