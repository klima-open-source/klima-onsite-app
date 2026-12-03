import { describe, expect, it } from 'vitest'
import { isEasyPin, isPinFormat } from './pin'

// The rule that keeps a four-digit secret from being guessed on the first tries. Table-tested, and the same table
// the database holds (`access_pin_ok`): a PIN the phone lets through and the database refuses would be a dead end.

describe('isPinFormat', () => {
  it.each(['1357', '73512', '735192', '7351926', '73519264'])('accepts %s', (pin) => {
    expect(isPinFormat(pin)).toBe(true)
  })

  it.each([
    '',
    '735',
    '735192645',
    '73a1',
    '7351 ',
    ' 7351',
    '-7351',
    '7.351',
    '٣٤٥٦',
    '７３５１',
    '7351\n',
  ])('refuses %j', (pin) => {
    expect(isPinFormat(pin)).toBe(false)
  })
})

describe('isEasyPin', () => {
  const EASY: Array<[string, string]> = [
    ...['0000', '1111', '2222', '9999', '000000', '88888888'].map((pin): [string, string] => [
      pin,
      'one digit',
    ]),
    ...[
      '1234',
      '2345',
      '3456',
      '0123',
      '4567',
      '7890',
      '8901',
      '12345',
      '234567',
      '1234567',
      '90123',
    ].map((pin): [string, string] => [pin, 'a run up']),
    ...['4321', '9876', '3210', '8765', '54321', '987654', '0987'].map((pin): [string, string] => [
      pin,
      'a run down',
    ]),
    ...['1212', '6969', '4545', '123123', '12341234', '121212', '5959'].map(
      (pin): [string, string] => [pin, 'a block repeated'],
    ),
    ...['1122', '3344', '9900'].map((pin): [string, string] => [pin, 'two pairs']),
    ...['1940', '1985', '2000', '2025', '2030', '1999', '2010'].map((pin): [string, string] => [
      pin,
      'a year',
    ]),
    ...['2580', '1004', '2000', '1010', '0852', '1313', '2222', '1357', '2468'].map(
      (pin): [string, string] => [pin, 'a common one'],
    ),
  ]

  it.each(EASY)('refuses %s (%s)', (pin) => {
    expect(isEasyPin(pin)).toBe(true)
  })

  it.each(['7351', '8264', '1939', '2031', '4729', '0628', '73512', '73519264', '2713', '9027'])(
    'lets %s through',
    (pin) => {
      expect(isEasyPin(pin)).toBe(false)
    },
  )

  it("refuses the first and the last four digits of the person's own cédula, and only hers", () => {
    expect(isEasyPin('5829', '58291746')).toBe(true)
    expect(isEasyPin('1746', '58291746')).toBe(true)
    expect(isEasyPin('5829', '7351926')).toBe(false)
    expect(isEasyPin('1746', undefined)).toBe(false)
    expect(isEasyPin('2917', '58291746')).toBe(false)
  })
})
