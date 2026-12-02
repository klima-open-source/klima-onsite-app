import { describe, expect, it } from 'vitest'
import { normalizeCedula } from './cedula'

// The rule that fixes who a person is. Only the digest of what this returns is ever stored, so changing the rule
// later is as costly as losing the pepper: every digest stops matching. It is written down here, case by case,
// before the first real claim.

describe('normalizeCedula', () => {
  it.each([
    ['1234567890', '1234567890'],
    ['1.234.567', '1234567'],
    ['1,234,567', '1234567'],
    ['1 234 567', '1234567'],
    ['1-234-567', '1234567'],
    ["1'234'567", '1234567'],
    [' 1.234.567 ', '1234567'],
    [' 52.123.456\n', '52123456'],
    ['0123456', '123456'],
    ['000123456', '123456'],
    ['0.123.456', '123456'],
    ['12345', '12345'],
    ['-12345-', '12345'],
    ['123456789012', '123456789012'],
  ])('reads %j as %j', (typed, digits) => {
    expect(normalizeCedula(typed)).toBe(digits)
  })

  it('«0123456» and «123456» are the same person, and «1.234.567» is «1234567»', () => {
    expect(normalizeCedula('0123456')).toBe(normalizeCedula('123456'))
    expect(normalizeCedula('1.234.567')).toBe(normalizeCedula('1234567'))
  })

  it.each([
    ['00000', 'only zeros are no cédula'],
    ['0000012', 'two digits once the zeros go'],
    ['1234', 'four digits'],
    ['1234567890123', 'thirteen digits'],
    ['0001234567890123', 'thirteen digits after the zeros'],
    ['', 'nothing'],
    ['   ', 'only separators'],
    ['CC 123456', 'letters'],
    ['E1234567', 'an alphanumeric passport cannot claim in v1'],
    ['12345a', 'a letter at the end'],
    ['12.345/6', 'a slash'],
    ['１２３４５６７８', 'full-width digits'],
    ['١٢٣٤٥٦٧٨', 'Arabic-Indic digits'],
  ])('refuses %j (%s)', (typed) => {
    expect(normalizeCedula(typed)).toBeNull()
  })
})
