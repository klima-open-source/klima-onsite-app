/**
 * What «Jornada» says, pure, from the hours of this phone's marks
 * (`jornadaOf`): the card's line, the screen's lines for today, what MARCAR
 * says and the date under the title — and «Mi registro»'s one number. Nothing
 * is said that the marks do not hold: no marks today, no line.
 */
import { APP_TIME_ZONE } from '~/config/app';
import { timeOfDay } from '~/utils/date';
import { capitalize } from '~/utils/string';
import { formatDuration } from '../../day/month-overtime';
import type { Jornada, WorkDay } from '../../day/month-overtime';
import { JORNADA_TEXTS } from './texts';

const CARD_SEPARATOR = ' · ';
/** `YYYY-MM-DD`: the month and the day inside a date. */
const MONTH_AT = { start: 5, end: 7 } as const;
const DAY_AT = 8;

function timeOf(at: string): string {
  return timeOfDay(at, APP_TIME_ZONE);
}

/** «Entrada 7:02 a. m. · llevas 5 h 10 min», «… · salida 5:10 p. m.», «Salida 5:10 p. m.»; null with no mark today. */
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

/** «Tiempo extra estimado en diciembre: 14 h 30 min» — only with at least one day of entry and exit this month. */
export function recordLine(jornada: Jornada): string | null {
  if (jornada.month.completeDays === 0) return null;
  return JORNADA_TEXTS.recordExtra(
    monthName(jornada.today.date),
    formatDuration(jornada.month.extraMinutes),
  );
}

/** The hours of today (running or closed) and, past the reference, the estimated extra. */
export function todayLines(today: WorkDay): {
  hours: string | null;
  extra: string | null;
} {
  if (today.minutes === null) return { hours: null, extra: null };
  const duration = formatDuration(today.minutes);
  return {
    hours: today.running
      ? JORNADA_TEXTS.running(duration)
      : JORNADA_TEXTS.closed(duration),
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

/** «diciembre», from `YYYY-MM-DD`. */
function monthName(date: string): string {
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
