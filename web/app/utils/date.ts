import { APP_LOCALE } from '~/config/app'

export type TimeFilter =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'last_90_days'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'all_time'

const TIME_FILTER_LABELS: Record<TimeFilter, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  last_7_days: 'Last 7 days',
  last_30_days: 'Last 30 days',
  last_90_days: 'Last 90 days',
  this_month: 'This month',
  last_month: 'Last month',
  this_year: 'This year',
  last_year: 'Last year',
  all_time: 'All time',
}

export function timeFilterLabel(filter: TimeFilter): string {
  return TIME_FILTER_LABELS[filter] ?? filter
}

export function isValidDate(value: string): boolean {
  if (!value) return false
  return !Number.isNaN(new Date(value).getTime())
}

export function formatDate(date: string | Date, locale = 'en'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(date))
}

export function relativeTime(date: string | Date, locale = 'en'): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const diff = (new Date(date).getTime() - Date.now()) / 1000
  const abs = Math.abs(diff)
  if (abs < 60) return rtf.format(Math.round(diff), 'second')
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
  return rtf.format(Math.round(diff / 86400), 'day')
}

export function isExpired(date: string | Date): boolean {
  return new Date(date).getTime() < Date.now()
}

/**
 * Today's date (`YYYY-MM-DD`) in the given timezone. Not `toISOString()`: that
 * is the UTC day, which in Colombia is already tomorrow from 7 pm.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // The Canadian English locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now)
}

/** `YYYY-MM-DD` plus whole days, computed on the calendar date alone. */
export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * "7:02 a. m.": the time of day in the given timezone, as written in Colombia.
 * Built from parts rather than taken whole from `Intl`: the full string carries
 * runtime-dependent invisible spaces around "p. m.", which would make the same
 * time read differently depending on the Node version or the phone.
 */
export function timeOfDay(date: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(date))

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? ''
  const period = part('dayPeriod').toLowerCase().startsWith('a') ? 'a. m.' : 'p. m.'

  return `${part('hour')}:${part('minute')} ${period}`
}

/** «lunes»: the day of the week in the given timezone, as written in Colombia. */
export function weekdayName(date: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone, weekday: 'long' }).format(new Date(date))
}

/** «30 de noviembre»: the day and the month in the given timezone, as written in Colombia. */
export function dayAndMonth(date: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone,
    day: 'numeric',
    month: 'long',
  }).formatToParts(new Date(date))
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? ''
  return `${part('day')} de ${part('month')}`
}

/** The hour of the day (0–23) in the given timezone. */
export function hourIn(timeZone: string, now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now),
  )
}
