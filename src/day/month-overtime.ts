/**
 * A person's hours from the marks on this phone, pure: today (running or
 * closed), the week from Monday to Sunday, and the estimated overtime of the
 * month. Only marks — nothing is asked, nothing comes from a server — so every
 * extra figure is an estimate, and the screens say so («estimado», «Lo aprueba
 * tu líder.»); the official hours come from Sunboarding (F8).
 *
 * The rule (identidad §R.4.1, UX §3.7): for each day with an entry and an
 * exit, what goes beyond the reference shift; added up over the month. A day
 * is its first entry to the exit that closes it — the presence, lunch
 * included, as the reference counts it. An exit before the first entry is
 * ignored; a day whose last mark is an entry is still running today, and on
 * any other day is not complete. Sunday has no estimate: the whole day is
 * dominical, and the company settles it. A national holiday is dominical
 * too, so it has none either (identidad TN.2, «Festivos nacionales»): which
 * days are holidays is the caller's to say (`isHoliday`), as this module
 * imports nothing.
 *
 * Dates are Bogotá days (`YYYY-MM-DD`); a mark's `at` is Bogotá wall time.
 */
import { MarkKind } from './types';
import type { DayMark } from './types';

/**
 * The reference shift, 8 h of presence: the legal maximum of 42 h a week from
 * 2026-07-15 (Ley 2101 de 2021) over the 6 days Klima treats as working days
 * is 7 h, plus 1 h of lunch the phone does not see (UX §3.7,
 * `REFERENCE_SHIFT_MINUTES`).
 */
const REFERENCE_SHIFT_MINUTES = 480;
/** Beyond 16 h an exit was surely missed, or the clock is wrong: no hours, no estimate (UX §3.7). */
const MAX_PLAUSIBLE_SHIFT_MINUTES = 960;
const MINUTE_MS = 60_000;
const DAYS_IN_WEEK = 7;
const SUNDAY = 0;
/** `YYYY-MM-DD`: where the day ends in a mark's `at`. */
const DATE_LENGTH = 10;
/** `YYYY-MM`. */
const MONTH_LENGTH = 7;

export enum DayStatus {
  /** An entry and the exit that closes the day, within what is plausible. */
  COMPLETE = 'complete',
  /** Some mark, but not a complete day (today's, while it runs). */
  PARTIAL = 'partial',
  NONE = 'none',
}

export interface WorkDay {
  date: string;
  /** The first entry of the day. */
  entryAt: string | null;
  /** The exit that closes the day; on a day with no entry, its last exit (shown, never counted). */
  exitAt: string | null;
  /** From the entry to the exit, or to now while it runs; null when nothing can be counted. */
  minutes: number | null;
  /** Today, the last mark an entry. */
  running: boolean;
  /** What goes beyond the reference shift: 0 below it, on a Sunday and when nothing is counted. */
  extraMinutes: number;
  status: DayStatus;
}

export interface MonthOvertime {
  /** Days of the month with an entry and an exit. */
  completeDays: number;
  /** Their estimated overtime, added up. */
  extraMinutes: number;
}

export interface Jornada {
  today: WorkDay;
  /** Monday to Sunday of today's week. */
  week: WorkDay[];
  month: MonthOvertime;
}

function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function shiftDate(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, DATE_LENGTH);
}

function weekStart(date: string): string {
  return shiftDate(date, -((weekdayOf(date) + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK));
}

function minutesBetween(from: string | Date, to: string | Date): number {
  return Math.floor(
    (new Date(to).getTime() - new Date(from).getTime()) / MINUTE_MS,
  );
}

function plausible(minutes: number): boolean {
  return minutes > 0 && minutes <= MAX_PLAUSIBLE_SHIFT_MINUTES;
}

function workDay(
  marks: readonly DayMark[],
  date: string,
  today: string,
  now: Date,
  isHoliday: (date: string) => boolean,
): WorkDay {
  const ofDay = marks
    .filter(item => item.at.slice(0, DATE_LENGTH) === date)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const firstEntry = ofDay.findIndex(item => item.kind === MarkKind.ENTRADA);
  if (firstEntry < 0) {
    const exits = ofDay.filter(item => item.kind === MarkKind.SALIDA);
    return {
      date,
      entryAt: null,
      exitAt: exits.length > 0 ? exits[exits.length - 1].at : null,
      minutes: null,
      running: false,
      extraMinutes: 0,
      status: exits.length > 0 ? DayStatus.PARTIAL : DayStatus.NONE,
    };
  }
  const entryAt = ofDay[firstEntry].at;
  const last = ofDay[ofDay.length - 1];
  const closed = last.kind === MarkKind.SALIDA;
  const running = !closed && date === today;
  const span = closed
    ? minutesBetween(entryAt, last.at)
    : running
    ? minutesBetween(entryAt, now)
    : null;
  const minutes = span !== null && plausible(span) ? span : null;
  const extraMinutes =
    minutes !== null && weekdayOf(date) !== SUNDAY && !isHoliday(date)
      ? Math.max(0, minutes - REFERENCE_SHIFT_MINUTES)
      : 0;
  return {
    date,
    entryAt,
    exitAt: closed ? last.at : null,
    minutes,
    running,
    extraMinutes,
    status: closed && minutes !== null ? DayStatus.COMPLETE : DayStatus.PARTIAL,
  };
}

/** The days to read for `today`'s Jornada: from the start of its week or of its month, whichever is first. */
export function marksRange(today: string): { from: string; to: string } {
  const week = weekStart(today);
  const month = `${today.slice(0, MONTH_LENGTH)}-01`;
  return { from: week < month ? week : month, to: today };
}

/** No day is a holiday: what a caller that names none gets. */
const NO_HOLIDAYS = () => false;

/**
 * Today, the week and the month, from the marks of `marksRange(today)`.
 * `isHoliday` names the national holidays (`YYYY-MM-DD`), which have no
 * estimate, as a Sunday.
 */
export function jornadaOf(input: {
  marks: readonly DayMark[];
  today: string;
  now: Date;
  isHoliday?: (date: string) => boolean;
}): Jornada {
  const { marks, today, now, isHoliday = NO_HOLIDAYS } = input;
  const dayOf = (date: string) => workDay(marks, date, today, now, isHoliday);
  const monday = weekStart(today);
  const week = Array.from({ length: DAYS_IN_WEEK }, (_, index) =>
    dayOf(shiftDate(monday, index)),
  );
  const month = today.slice(0, MONTH_LENGTH);
  const days = [
    ...new Set(marks.map(item => item.at.slice(0, DATE_LENGTH))),
  ].filter(date => date.slice(0, MONTH_LENGTH) === month && date <= today);
  const complete = days
    .map(dayOf)
    .filter(day => day.status === DayStatus.COMPLETE);
  return {
    today: dayOf(today),
    week,
    month: {
      completeDays: complete.length,
      extraMinutes: complete.reduce((sum, day) => sum + day.extraMinutes, 0),
    },
  };
}

const MINUTES_IN_HOUR = 60;

/** «45 min» · «8 h» · «9 h 12 min» · «1 h 05 min» (UX §3.7). */
export function formatDuration(minutes: number): string {
  const whole = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(whole / MINUTES_IN_HOUR);
  const rest = whole % MINUTES_IN_HOUR;
  if (hours === 0) return `${rest} min`;
  if (rest === 0) return `${hours} h`;
  return `${hours} h ${String(rest).padStart(2, '0')} min`;
}
