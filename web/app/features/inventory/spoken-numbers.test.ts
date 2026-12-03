import { describe, expect, it } from 'vitest'
import { numbersSaid } from '~/features/inventory/spoken-numbers'

const said = (text: string) => [...numbersSaid(text)].sort((a, b) => a - b)

describe('the numbers a person said', () => {
  it('reads digits, with a decimal comma or point', () => {
    expect(said('llegaron 40 paneles')).toEqual([40])
    expect(said('2,5 metros')).toEqual([2.5])
  })

  it('reads the dot as a thousands mark, and a short one both ways: the person will see the number', () => {
    expect(said('1.200 tornillos')).toEqual([1200])
    expect(said('3.5 kilos')).toEqual([3.5, 3500])
  })

  it('reads numbers in words, simple and compound', () => {
    expect(said('doce paneles')).toEqual([12])
    expect(said('veintitrés bolsas')).toEqual([23])
    expect(said('treinta y cinco cajas')).toEqual([35])
    expect(said('ciento veinte metros')).toEqual([120])
    expect(said('dos mil tornillos')).toEqual([2000])
    expect(said('cien palas')).toEqual([100])
  })

  it('a compound number is one number: its parts were not said apart', () => {
    expect(numbersSaid('treinta y cinco cajas').has(5)).toBe(false)
    expect(numbersSaid('treinta y cinco cajas').has(30)).toBe(false)
  })

  it('reads half, and a whole and a half', () => {
    expect(said('media caja de tornillos')).toEqual([0.5])
    expect(said('medio rollo')).toEqual([0.5])
    expect(said('dos y media cajas')).toEqual([2.5])
    expect(said('uno y medio')).toEqual([1.5])
  })

  it('reads «un», «una» and «uno» as one, and the pair and the dozen', () => {
    expect(said('una caja')).toEqual([1])
    expect(said('un par de guantes')).toEqual([2])
    expect(said('una docena de tornillos')).toEqual([12])
  })

  it('reads two numbers apart when they are two phrases', () => {
    expect(said('llegaron cuarenta paneles y salieron doce')).toEqual([12, 40])
  })

  it('knows no number in what has none', () => {
    expect(said('unos paneles para la mesa')).toEqual([])
  })

  it('ignores accents and capitals', () => {
    expect(said('VEINTIDÓS cajas')).toEqual([22])
  })
})
