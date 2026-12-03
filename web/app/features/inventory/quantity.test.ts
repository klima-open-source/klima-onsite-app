import { describe, expect, it } from 'vitest'
import { parseQuantity, QuantityReading } from '~/features/inventory/quantity'

const ok = (value: number) => ({ reading: QuantityReading.OK, value })
const ambiguous = (decimal: number, thousands: number) => ({ reading: QuantityReading.AMBIGUOUS, decimal, thousands })
const invalid = { reading: QuantityReading.INVALID }

describe('a quantity as it is written in Colombia', () => {
  it.each([
    ['40', ok(40)],
    [' 12 ', ok(12)],
    ['1.200', ok(1200)],
    ['12.000', ok(12000)],
    ['1.000.000', ok(1000000)],
    ['1,5', ok(1.5)],
    ['0,5', ok(0.5)],
    ['2,125', ok(2.125)],
    ['1.200,5', ok(1200.5)],
    ['1.000,25', ok(1000.25)],
    ['0.5', ok(0.5)],
    ['1000000', ok(1000000)],
  ])('reads «%s» one way only', (text, expected) => {
    expect(parseQuantity(text)).toEqual(expected)
  })

  it.each([
    ['1.5', ambiguous(1.5, 1500)],
    ['2.25', ambiguous(2.25, 2250)],
    ['12.5', ambiguous(12.5, 12500)],
    ['3.05', ambiguous(3.05, 3050)],
  ])('«%s» is ambiguous: it is never read one way silently', (text, expected) => {
    expect(parseQuantity(text)).toEqual(expected)
  })

  it.each(['', ' ', 'doce', '0', '0,0', '-3', '1,0001', '1 000', '12 cajas', '1000001', '1,2,3', '1.2.3', '1.2345', '1.5,5', ',5', '1,', '.5', '1.200.00', '1.200.000', 'NaN'])(
    'reads «%s» as no quantity at all',
    (text) => {
      expect(parseQuantity(text)).toEqual(invalid)
    },
  )

  it('an ambiguous reading that would be out of range on one side is not ambiguous', () => {
    // «1000.5» as thousands would be over the limit: only the decimal reading is a quantity.
    expect(parseQuantity('1000.5')).toEqual(ok(1000.5))
  })
})
