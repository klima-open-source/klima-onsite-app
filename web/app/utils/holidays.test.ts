import { describe, expect, it } from 'vitest'
import { addDays } from '~/utils/date'
import { isColombianHoliday } from '~/utils/holidays'

/** Every day of `year` the rule names, in order. */
function holidaysOf(year: number): string[] {
  const days: string[] = []
  for (let day = `${year}-01-01`; day.startsWith(String(year)); day = addDays(day, 1)) {
    if (isColombianHoliday(day)) days.push(day)
  }
  return days
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
const MONDAY = 1

// Derived by hand from the rules, with Easter on 5 April 2026 and 28 March 2027.
const Y2026 = [
  '2026-01-01', // Año Nuevo (jueves)
  '2026-01-12', // Reyes: el 6 es martes → lunes 12
  '2026-03-23', // San José: el 19 es jueves → lunes 23
  '2026-04-02', // Jueves Santo
  '2026-04-03', // Viernes Santo
  '2026-05-01', // Día del Trabajo
  '2026-05-18', // Ascensión: Pascua + 43
  '2026-06-08', // Corpus Christi: Pascua + 64
  '2026-06-15', // Sagrado Corazón: Pascua + 71
  '2026-06-29', // San Pedro y San Pablo: ya es lunes
  '2026-07-13', // Virgen de Chiquinquirá (Ley 2578 de 2026): el 9 es jueves → lunes 13
  '2026-07-20', // Independencia
  '2026-08-07', // Batalla de Boyacá
  '2026-08-17', // Asunción: el 15 es sábado → lunes 17
  '2026-10-12', // Día de la Raza: ya es lunes
  '2026-11-02', // Todos los Santos: el 1 es domingo → lunes 2
  '2026-11-16', // Independencia de Cartagena: el 11 es miércoles → lunes 16
  '2026-12-08', // Inmaculada Concepción
  '2026-12-25', // Navidad
]

const Y2027 = [
  '2027-01-01', // Año Nuevo (viernes)
  '2027-01-11', // Reyes: el 6 es miércoles → lunes 11
  '2027-03-22', // San José: el 19 es viernes → lunes 22
  '2027-03-25', // Jueves Santo
  '2027-03-26', // Viernes Santo
  '2027-05-01', // Día del Trabajo, sábado: no se mueve
  '2027-05-10', // Ascensión: Pascua + 43
  '2027-05-31', // Corpus Christi: Pascua + 64
  '2027-06-07', // Sagrado Corazón: Pascua + 71
  '2027-07-05', // San Pedro y San Pablo: el 29 de junio es martes → lunes 5 de julio
  '2027-07-12', // Virgen de Chiquinquirá: el 9 es viernes → lunes 12
  '2027-07-20', // Independencia
  '2027-08-07', // Batalla de Boyacá, sábado: no se mueve
  '2027-08-16', // Asunción: el 15 es domingo → lunes 16
  '2027-10-18', // Día de la Raza: el 12 es martes → lunes 18
  '2027-11-01', // Todos los Santos: ya es lunes
  '2027-11-15', // Independencia de Cartagena: el 11 es jueves → lunes 15
  '2027-12-08', // Inmaculada Concepción
  '2027-12-25', // Navidad, sábado: no se mueve
]

describe('isColombianHoliday: the national holidays, by the rules', () => {
  it('2026, holiday by holiday', () => {
    expect(holidaysOf(2026)).toEqual(Y2026)
  })

  it('2027, holiday by holiday', () => {
    expect(holidaysOf(2027)).toEqual(Y2027)
  })

  it.each([
    // Year, Easter Sunday (Gregorian): Holy Thursday and Good Friday are the two days before it.
    [2008, '2008-03-23'],
    [2011, '2011-04-24'],
    [2019, '2019-04-21'],
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2038, '2038-04-25'],
  ])('%i: Holy Thursday and Good Friday come before Easter Sunday %s', (_year, easter) => {
    expect(isColombianHoliday(addDays(easter, -3))).toBe(true)
    expect(isColombianHoliday(addDays(easter, -2))).toBe(true)
    expect(isColombianHoliday(addDays(easter, -1))).toBe(false)
    expect(isColombianHoliday(easter)).toBe(false)
    expect(isColombianHoliday(addDays(easter, 43))).toBe(true)
    expect(isColombianHoliday(addDays(easter, 64))).toBe(true)
    expect(isColombianHoliday(addDays(easter, 71))).toBe(true)
  })

  it('a moved holiday that falls on a Monday stays; otherwise it moves to the next Monday, and its own day is ordinary', () => {
    expect(isColombianHoliday('2026-06-29')).toBe(true)
    expect(isColombianHoliday('2026-11-01')).toBe(false)
    expect(isColombianHoliday('2026-11-02')).toBe(true)
    expect(isColombianHoliday('2026-08-15')).toBe(false)
    expect(isColombianHoliday('2026-08-17')).toBe(true)
  })

  it('9 July is one from 2026 on, when Ley 2578 de 2026 made it one: never before', () => {
    // 2025: the 9th was a Wednesday; its Monday, the 14th, was an ordinary day.
    expect(isColombianHoliday('2025-07-14')).toBe(false)
    expect(isColombianHoliday('2026-07-13')).toBe(true)
  })

  it('a fixed holiday never moves, whatever day it falls on', () => {
    expect(isColombianHoliday('2027-05-01')).toBe(true)
    expect(isColombianHoliday('2027-05-03')).toBe(false)
    expect(isColombianHoliday('2027-12-25')).toBe(true)
    expect(isColombianHoliday('2027-12-27')).toBe(false)
  })

  it('every holiday but the fixed ones and Holy Thursday and Good Friday is a Monday, ten years running', () => {
    const fixed = ['01-01', '05-01', '07-20', '08-07', '12-08', '12-25']
    for (let year = 2026; year < 2036; year += 1) {
      const days = holidaysOf(year)
      expect(days.length).toBeGreaterThanOrEqual(17)
      const holy = days.filter((day) => weekday(day) === 4 || weekday(day) === 5)
      const others = days.filter((day) => !fixed.includes(day.slice(5)) && !holy.includes(day))
      expect(others.every((day) => weekday(day) === MONDAY)).toBe(true)
    }
  })

  it('an ordinary day, and a Sunday, are not holidays', () => {
    expect(isColombianHoliday('2026-12-02')).toBe(false)
    expect(isColombianHoliday('2026-12-06')).toBe(false)
  })
})
