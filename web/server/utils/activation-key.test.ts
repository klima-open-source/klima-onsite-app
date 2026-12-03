import { describe, expect, it } from 'vitest'
import { newActivationKey, normaliseKey } from './activation-key'

describe('newActivationKey', () => {
  it('is 8 characters of an alphabet with no 0, O, 1 or I', () => {
    for (let i = 0; i < 200; i++) {
      expect(newActivationKey()).toMatch(/^[2-9A-HJ-NP-Z]{8}$/)
    }
  })

  it('does not repeat, and uses the whole alphabet', () => {
    const keys = Array.from({ length: 500 }, () => newActivationKey())

    expect(new Set(keys).size).toBe(500)
    expect(new Set(keys.join('')).size).toBe(32)
  })
})

describe('normaliseKey', () => {
  it.each([
    ['K7M2QX9A', 'K7M2QX9A'],
    ['k7m2qx9a', 'K7M2QX9A'],
    ['K7M2-QX9A', 'K7M2QX9A'],
    [' k7m2 qx9a\n', 'K7M2QX9A'],
    ['k7m2 - qx9a', 'K7M2QX9A'],
  ])('reads %j as %j', (typed, key) => {
    expect(normaliseKey(typed)).toBe(key)
  })
})
