import { describe, expect, it } from 'vitest'
import {
  activationKeyDigitsOf,
  formatActivationKey,
  normalizeActivationKey,
} from './activation-key'

describe('the temporary key, in one place', () => {
  it.each([
    ['12345678', '12345678'],
    ['1234 5678', '12345678'],
    ['1234-5678', '12345678'],
    [' 1234 - 5678\n', '12345678'],
    ['12 34 56 78', '12345678'],
  ])('reads %j as %j', (typed, digits) => {
    expect(normalizeActivationKey(typed)).toBe(digits)
  })

  it.each(['', '1234567', '123456789', 'K7M2QX9A', '1234 567a', '١٢٣٤٥٦٧٨'])('does not take %j', (typed) => {
    expect(normalizeActivationKey(typed)).toBeNull()
  })

  it('shows two groups of four, and groups what is partial as far as it goes', () => {
    expect(formatActivationKey('12345678')).toBe('1234 5678')
    expect(formatActivationKey('123')).toBe('123')
    expect(formatActivationKey('123456')).toBe('1234 56')
  })

  it('a field keeps only digits and no more than eight', () => {
    expect(activationKeyDigitsOf('12-34 56a78 99')).toBe('12345678')
  })
})
