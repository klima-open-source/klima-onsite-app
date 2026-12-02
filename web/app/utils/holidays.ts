/**
 * Colombia's national holidays, computed: no list to keep up to date, the same
 * on the server and on the phone.
 *
 * - On their day, whatever day of the week it is: 1 January, 1 May, 20 July,
 *   7 August, 8 December and 25 December; and Holy Thursday and Good Friday.
 * - Moved to the following Monday when they do not fall on one (Ley 51 de
 *   1983, «Ley Emiliani»): 6 January, 19 March, 29 June, 15 August,
 *   12 October, 1 November and 11 November; and, from 2026, 9 July (Ley 2578
 *   de 2026, art. 6: Nuestra Señora del Rosario de Chiquinquirá, under Ley 51
 *   de 1983; in force since its promulgation, 1 June 2026).
 * - From Easter, already on their Monday: Ascension (Easter + 43), Corpus
 *   Christi (Easter + 64) and the Sacred Heart (Easter + 71).
 *
 * Dates are calendar days, `YYYY-MM-DD`.
 */
import { addDays } from '~/utils/date'

/** `MM-DD` of the holidays kept on their day. */
const ON_THEIR_DAY = ['01-01', '05-01', '07-20', '08-07', '12-08', '12-25'] as const

/** The holidays moved to the following Monday when they do not fall on one: `MM-DD`, and the first year it is one. */
const TO_MONDAY: ReadonlyArray<{ day: string; since?: number }> = [
  { day: '01-06' },
  { day: '03-19' },
  { day: '06-29' },
  // Ley 2578 de 2026, art. 6.
  { day: '07-09', since: 2026 },
  { day: '08-15' },
  { day: '10-12' },
  { day: '11-01' },
  { day: '11-11' },
]

/** Days from Easter Sunday: Holy Thursday and Good Friday, then Ascension, Corpus Christi and the Sacred Heart on their Mondays. */
const FROM_EASTER = [-3, -2, 43, 64, 71] as const

const DAYS_IN_WEEK = 7
const MONDAY = 1
/** `YYYY-MM-DD` → its year. */
const YEAR_LENGTH = 4

/** Easter Sunday of a Gregorian year (the anonymous algorithm of Meeus, Jones and Butcher). */
function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The day itself when it is a Monday, else the Monday after it. */
function mondayFrom(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, (DAYS_IN_WEEK + MONDAY - weekday) % DAYS_IN_WEEK)
}

function holidaysOf(year: number): Set<string> {
  const easter = easterSunday(year)
  return new Set([
    ...ON_THEIR_DAY.map((day) => `${year}-${day}`),
    ...TO_MONDAY.filter(({ since }) => since === undefined || year >= since).map(({ day }) =>
      mondayFrom(`${year}-${day}`),
    ),
    ...FROM_EASTER.map((days) => addDays(easter, days)),
  ])
}

/** Whether `date` (`YYYY-MM-DD`) is a national holiday in Colombia. */
export function isColombianHoliday(date: string): boolean {
  return holidaysOf(Number(date.slice(0, YEAR_LENGTH))).has(date)
}
