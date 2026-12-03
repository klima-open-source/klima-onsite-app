/**
 * What a PIN is, in one place: the phone checks it as the person types and the server checks it again before it
 * reaches the database, which holds the same rules. A PIN is 4 to 8 digits, typed on a number pad, as a bank card's.
 *
 * Four digits are only 10,000 combinations, and people choose the obvious ones, so the easy ones are refused:
 * all one digit (0000…9999), a run up or down (1234, 4321, 7890), a block repeated (1212, 6969, 123123), two pairs
 * (1122), a year from 1940 to 2030, one of the PINs people choose most, and the first or the last four digits of
 * the person's own cédula (which only the server and the phone know). The protection that does the work is the
 * lockout on the server (three failures) and that nobody can read the hash; this keeps the guesses from being the
 * first thousand.
 */

const PIN_MIN_DIGITS = 4
const PIN_MAX_DIGITS = 8

const PIN_FORMAT = new RegExp(`^[0-9]{${PIN_MIN_DIGITS},${PIN_MAX_DIGITS}}$`)
const ASCENDING = '0123456789012345'
const DESCENDING = '9876543210987654'
const ALL_ONE_DIGIT = /^(.)\1*$/
const REPEATED_BLOCK = /^(.{2,4})\1+$/
const TWO_PAIRS = /^(.)\1(.)\2$/
const FIRST_YEAR = 1940
const LAST_YEAR = 2030
const CEDULA_PART_DIGITS = 4

/** The PINs people choose most (the database holds the same list, `access_common_pins`). */
const COMMON_PINS: readonly string[] = [
  '2580',
  '1004',
  '2000',
  '1010',
  '0852',
  '1313',
  '2222',
  '1357',
  '2468',
  '1379',
  '1590',
  '1478',
  '1236',
  '6174',
  '1020',
  '1030',
  '0007',
  '0001',
  '1007',
  '1024',
  '1230',
  '1580',
  '5683',
  '1717',
  '2323',
  '3030',
  '1515',
  '2020',
  '1414',
  '8520',
  '0258',
  '1596',
  '7410',
  '3698',
]

/** Whether it is 4 to 8 digits and nothing else. */
export function isPinFormat(pin: string): boolean {
  return PIN_FORMAT.test(pin)
}

/**
 * Whether a PIN of the right format is easy to guess. `cedulaDigits` are the digits of the person's own cédula
 * (as `normalizeCedula` gives them): the first four and the last four are what a person reaches for.
 */
export function isEasyPin(pin: string, cedulaDigits?: string): boolean {
  if (
    ALL_ONE_DIGIT.test(pin) ||
    ASCENDING.includes(pin) ||
    DESCENDING.includes(pin) ||
    REPEATED_BLOCK.test(pin) ||
    TWO_PAIRS.test(pin) ||
    COMMON_PINS.includes(pin)
  ) {
    return true
  }
  if (pin.length === 4 && Number(pin) >= FIRST_YEAR && Number(pin) <= LAST_YEAR) return true
  if (cedulaDigits !== undefined && cedulaDigits.length >= CEDULA_PART_DIGITS) {
    return (
      pin === cedulaDigits.slice(0, CEDULA_PART_DIGITS) ||
      pin === cedulaDigits.slice(-CEDULA_PART_DIGITS)
    )
  }
  return false
}
