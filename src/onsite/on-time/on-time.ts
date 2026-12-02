/**
 * «Reportes a tiempo», pure: the person's own count of the month in words, for
 * the «Mi registro» card and screen. Only a count the server gave says
 * anything, and only once something was expected of her this month: never a
 * made-up number, never «0 de 0», never anyone else's.
 */
import type { MonthOnTime } from '~/features/ranking/types';
import { monthName } from '../day/jornada-lines';
import { copyLine } from '../notices/requests';
import type { OnTimeCopy } from './on-time-store';
import { ON_TIME_TEXTS } from './texts';

/** «Reportes a tiempo en diciembre: 38 de 40.»; null without a count, or with nothing expected. */
export function onTimeLine(count: MonthOnTime | null): string | null {
  if (count === null || count.expected === 0) return null;
  return ON_TIME_TEXTS.line(
    monthName(count.month),
    count.onTime,
    count.expected,
  );
}

/**
 * What «Mi registro» shows of it: the line and — when the count is the copy on
 * the phone, not this session's answer — the date of that copy.
 */
export function onTimeShown(
  copy: OnTimeCopy | null,
  fresh: boolean,
): { line: string; copy: string | null } | null {
  const line = onTimeLine(copy?.count ?? null);
  if (copy === null || line === null) return null;
  return { line, copy: fresh ? null : copyLine(copy.fetchedAt) };
}
