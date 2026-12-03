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
    ['1.065.834.187', '1065834187'],
    ['1 065 834 187', '1065834187'],
    ["1'065'834'187", '1065834187'],
    ['52.123.456', '52123456'],
    ['1\u00a0065\u00a0834\u00a0187', '1065834187'],
    ['1 065\u00a0834 187', '1065834187'],
    ['123.456', '123456'],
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
    ['1065834187,00', 'a spreadsheet decimal tail'],
    ['1065834187.0', 'a decimal tail'],
    ['1065834187.00', 'a decimal tail with two zeros'],
    ['1.065.834.187,00', 'grouped, with a decimal tail'],
    ['1.065834187E9', 'scientific notation'],
    ['1065834187e0', 'scientific notation, lower case'],
    ['+1065834187', 'a plus sign'],
    ['1065.834.187', 'a first group of four'],
    ['1.06.834.187', 'a group of two'],
    ['1.065.834.18', 'a last group of two'],
    ['1..065.834', 'two separators in a row'],
    ['.1065834187', 'a leading separator'],
    ['1065834187.', 'a trailing separator'],
    ['1 234 5678', 'a last group of four'],
    ['1.065,834.187', 'a dot and a comma in one number'],
    ["1'065.834", 'an apostrophe and a dot'],
    ['1,065.834', 'a comma and a dot'],
    ['1065834,187', 'a decimal with three digits, after a first group of seven'],
    ['١٢٣٤٥٦٧٨', 'Arabic-Indic digits'],
  ])('refuses %j (%s)', (typed) => {
    expect(normalizeCedula(typed)).toBeNull()
  })
})
