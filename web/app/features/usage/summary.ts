/**
 * How the office reads the residents' use of the app on «Uso»: which days a
 * range covers, who to call because they stopped opening it, and how the
 * numbers are written. Pure; the page is `app/pages/uso.vue`.
 */
import type { DayRange } from '~/features/usage/types'
import { z } from 'zod'
import { UsageRange } from '~/features/usage/types'
import { addDays } from '~/utils/date'

/** The longest range the database summarises in one go. */
const MAX_RANGE_DAYS = 92
/** Not opening the app for this long is worth a call. */
export const IDLE_AFTER_DAYS = 2

const DAY_MS = 24 * 60 * 60 * 1000

export const USAGE_RANGE_LABELS: Record<UsageRange, string> = {
  [UsageRange.TODAY]: 'Hoy',
  [UsageRange.WEEK]: '7 días',
  [UsageRange.MONTH]: '30 días',
}

const RANGE_DAYS: Record<UsageRange, number> = {
  [UsageRange.TODAY]: 1,
  [UsageRange.WEEK]: 7,
  [UsageRange.MONTH]: 30,
}

/** Two Colombian days in order, no further apart than the database reads at once. */
export const DayRangeSchema = z
  .object({ from: z.iso.date('Fecha inválida.'), to: z.iso.date('Fecha inválida.') })
  .refine(
    ({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= MAX_RANGE_DAYS * DAY_MS,
    'Rango de fechas inválido.',
  )

/** The days a range covers, ending today. */
export function rangeOf(range: UsageRange, today: string): DayRange {
  return { from: addDays(today, 1 - RANGE_DAYS[range]), to: today }
}

/** True for whoever has not opened the app in `IDLE_AFTER_DAYS` days or more, or never has. */
export function isIdle(lastOpenAt: string | null, now: Date): boolean {
  if (lastOpenAt === null) return true
  return now.getTime() - Date.parse(lastOpenAt) >= IDLE_AFTER_DAYS * DAY_MS
}

/** «45 s», «3 min 20 s», «1 h 5 min»; a dash when there is nothing to say. */
export function durationLabel(seconds: number | null): string {
  if (seconds === null) return '—'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`
  if (minutes > 0) return rest > 0 ? `${minutes} min ${rest} s` : `${minutes} min`
  return `${rest} s`
}

/** «25 %»; a dash when there was nothing to count. */
export function percentLabel(percent: number | null): string {
  return percent === null ? '—' : `${percent} %`
}
