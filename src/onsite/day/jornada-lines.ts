/**
 * What «Jornada» says, pure, from the hours of this phone's marks
 * (`jornadaOf`): the card's line, the screen's lines for today, what MARCAR
 * says and the date under the title — and «Mi registro»'s one number. Nothing
 * is said that the marks do not hold: no marks today, no line.
 */
import { APP_TIME_ZONE } from '~/config/app';
import { timeOfDay } from '~/utils/date';
import { capitalize } from '~/utils/string';
import { WeekDayState } from '../../ui/WeekStrip';
import type { WeekStripDay } from '../../ui/WeekStrip';
import { DayStatus, formatDuration } from '../../day/month-overtime';
import type { Jornada, WorkDay } from '../../day/month-overtime';
import type { AttendanceSummary } from '../home/casa';
import { JORNADA_TEXTS } from './texts';

const CARD_SEPARATOR = ' · ';
/** `YYYY-MM-DD`: the month and the day inside a date. */
const MONTH_AT = { start: 5, end: 7 } as const;
const DAY_AT = 8;

function timeOf(at: string): string {
  return timeOfDay(at, APP_TIME_ZONE);
}

/** «Entrada 7:02 a. m. · lleva 5 h 10 min», «… · salida 5:10 p. m.», «Salida 5:10 p. m.»; null with no mark today. */
export function cardLine(today: WorkDay): string | null {
  if (today.entryAt === null) {
    return today.exitAt === null
      ? null
      : JORNADA_TEXTS.cardExitOnly(timeOf(today.exitAt));
  }
  const parts = [JORNADA_TEXTS.cardEntry(timeOf(today.entryAt))];
  if (today.exitAt !== null) {
    parts.push(JORNADA_TEXTS.cardExit(timeOf(today.exitAt)));
  } else if (today.minutes !== null) {
    parts.push(JORNADA_TEXTS.cardRunning(formatDuration(today.minutes)));
  }
  return parts.join(CARD_SEPARATOR);
}

/** Whose hours: «Jornada de Juan Pérez». */
export function jornadaTitle(name: string): string {
  return JORNADA_TEXTS.titleOf(name);
}

/** The month's figure on «Jornada»: «Tiempo extra estimado de Juan Pérez en diciembre». */
export function monthExtraTitle(jornada: Jornada, name: string): string {
  return JORNADA_TEXTS.monthExtraOf(name, monthName(jornada.today.date));
}

/**
 * «Mi registro»'s one number: «Tiempo extra estimado de Juan Pérez en
 * diciembre: 14 h 30 min.» — on the home's card, and on the «Mi registro»
 * screen with where it comes from and who approves it. Only with at least one
 * day of entry and exit this month, and only when the phone has exactly one
 * attendance profile: with more, the current profile may be anyone's (until
 * T2.16 links the account to one), and the place for hours is «Jornada»,
 * where they are named.
 */
export function recordLine(
  jornada: Jornada,
  attendance: Pick<AttendanceSummary, 'profiles' | 'ownerName'> | null,
): string | null {
  if (jornada.month.completeDays === 0) return null;
  if (attendance?.profiles !== 1 || !attendance.ownerName) return null;
  return JORNADA_TEXTS.recordExtra(
    attendance.ownerName,
    monthName(jornada.today.date),
    formatDuration(jornada.month.extraMinutes),
  );
}

/** The hours of today (running or closed), named for whose they are, and, past the reference, the estimated extra. */
export function todayLines(
  today: WorkDay,
  name: string,
): {
  hours: string | null;
  extra: string | null;
} {
  if (today.minutes === null) return { hours: null, extra: null };
  const duration = formatDuration(today.minutes);
  return {
    hours: today.running
      ? JORNADA_TEXTS.running(name, duration)
      : JORNADA_TEXTS.closed(name, duration),
    extra:
      today.extraMinutes > 0
        ? JORNADA_TEXTS.extra(formatDuration(today.extraMinutes))
        : null,
  };
}

/** MARCAR names what comes next by today's marks; with nothing known, or a day already closed, just «MARCAR». */
export function markLabel(today: WorkDay | null): string {
  if (today === null) return JORNADA_TEXTS.mark;
  if (today.entryAt === null) {
    return today.exitAt === null ? JORNADA_TEXTS.markEntry : JORNADA_TEXTS.mark;
  }
  return today.exitAt === null ? JORNADA_TEXTS.markExit : JORNADA_TEXTS.mark;
}

/** What the week strip's marks mean, in words: «✓ entrada y salida · ● sin completar · ○ sin marcas». */
export function weekLegend(): string {
  return Object.values(DayStatus)
    .map(status =>
      JORNADA_TEXTS.legendItem(
        JORNADA_TEXTS.dayGlyphs[status],
        JORNADA_TEXTS.dayStates[status],
      ),
    )
    .join(JORNADA_TEXTS.legendSeparator);
}

/** «diciembre», from `YYYY-MM-DD` or `YYYY-MM`. */
export function monthName(date: string): string {
  return JORNADA_TEXTS.months[
    Number(date.slice(MONTH_AT.start, MONTH_AT.end)) - 1
  ];
}

/** The day of the week, Monday first (the strip's order), from `YYYY-MM-DD`. */
function weekdayIndex(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** «Miércoles 2 de diciembre». */
export function dateTitle(date: string): string {
  return JORNADA_TEXTS.date(
    capitalize(JORNADA_TEXTS.weekdays[weekdayIndex(date)]),
    Number(date.slice(DAY_AT)),
    monthName(date),
  );
}

const WEEK_STATE: Record<DayStatus, WeekDayState> = {
  [DayStatus.COMPLETE]: WeekDayState.COMPLETE,
  [DayStatus.PARTIAL]: WeekDayState.PARTIAL,
  [DayStatus.NONE]: WeekDayState.NONE,
};

/**
 * The week, Monday to Sunday, as the strip draws it: the initial, the day of
 * the month, today marked, and each day's state in words for a screen reader.
 * `glyphs`: also the ✓ ● ○ under each day (the Jornada screen draws them with
 * their legend; the home's strip does not).
 */
export function weekStripDays(
  week: readonly WorkDay[],
  today: string,
  glyphs: boolean,
): WeekStripDay[] {
  return week.map((day, index) => ({
    key: day.date,
    initial: JORNADA_TEXTS.weekdayInitials[index],
    number: String(Number(day.date.slice(DAY_AT))),
    state: WEEK_STATE[day.status],
    today: day.date === today,
    label: JORNADA_TEXTS.dayOfWeek(
      JORNADA_TEXTS.weekdays[index],
      JORNADA_TEXTS.dayStates[day.status],
    ),
    glyph: glyphs ? JORNADA_TEXTS.dayGlyphs[day.status] : undefined,
  }));
}

/** The time of a mark, for a registry card's chip: «7:02 a. m.». */
export function markTime(at: string): string {
  return timeOf(at);
}
