/**
 * A quantity as a person writes it, read by the Colombian convention: the COMMA is the decimal separator and the DOT
 * groups thousands. «1.200» is 1200, «1,5» is 1.5, «1.200,5» is 1200.5. «1.5» is AMBIGUOUS — 1,5 or 1.500 — and is never
 * read silently one way: the caller asks the person which. One reader for the phone's field and for the digits the
 * server finds in what was said (`spoken-numbers.ts`).
 *
 * A quantity has at most three decimals (the database keeps three), is more than zero and at most `QUANTITY_MAX`.
 */
import { QUANTITY_MAX } from '~/features/inventory/rules'

export enum QuantityReading {
  /** One way to read it. */
  OK = 'ok',
  /** Two ways: the dot may be a decimal point or a thousands mark. */
  AMBIGUOUS = 'ambiguous',
  /** Not a quantity. */
  INVALID = 'invalid',
}

export type ParsedQuantity =
  | { reading: QuantityReading.OK; value: number }
  | { reading: QuantityReading.AMBIGUOUS; decimal: number; thousands: number }
  | { reading: QuantityReading.INVALID }

const INVALID: ParsedQuantity = { reading: QuantityReading.INVALID }

function ok(value: number): ParsedQuantity {
  return value > 0 && value <= QUANTITY_MAX ? { reading: QuantityReading.OK, value } : INVALID
}

const WHOLE = /^\d+$/
const COMMA_DECIMAL = /^\d+,\d{1,3}$/
const THOUSANDS = /^\d{1,3}(\.\d{3})+$/
const THOUSANDS_AND_DECIMAL = /^\d{1,3}(\.\d{3})+,\d{1,3}$/
/** A dot and one or two digits: a decimal point to one writer, a thousands mark with its zeros left off to another. */
const DOT_SHORT = /^(\d+)\.(\d{1,2})$/

export function parseQuantity(text: string): ParsedQuantity {
  const clean = text.trim()
  if (WHOLE.test(clean)) return ok(Number(clean))
  if (COMMA_DECIMAL.test(clean)) return ok(Number(clean.replace(',', '.')))
  if (THOUSANDS.test(clean)) return ok(Number(clean.replace(/\./g, '')))
  if (THOUSANDS_AND_DECIMAL.test(clean)) return ok(Number(clean.replace(/\./g, '').replace(',', '.')))
  const short = DOT_SHORT.exec(clean)
  if (short) {
    const whole = short[1]!
    const decimal = Number(clean)
    // «0.5» can only be a decimal: there is no thousands mark after a zero.
    if (Number(whole) === 0) return ok(decimal)
    const thousands = Number(`${whole}${short[2]!.padEnd(3, '0')}`)
    if (!(ok(decimal).reading === QuantityReading.OK && ok(thousands).reading === QuantityReading.OK)) {
      return ok(decimal)
    }
    return { reading: QuantityReading.AMBIGUOUS, decimal, thousands }
  }
  return INVALID
}
