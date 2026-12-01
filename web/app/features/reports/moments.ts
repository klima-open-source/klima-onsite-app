/**
 * The part of the day a report belongs to. The database decides it with the
 * same hours (`moment_of`); the phone only needs it to tell the resident what
 * she is looking at, and to correct a capture time that a wrong clock got wrong.
 */
import { APP_TIME_ZONE } from '~/config/app'
import { ReportMoment } from '~/features/reports/types'
import { hourIn, todayIn } from '~/utils/date'

/** From this hour (Bogotá) a report is a midday one. */
export const MIDDAY_FROM_HOUR = 11

/** From this hour (Bogotá) a report is an afternoon one. */
export const AFTERNOON_FROM_HOUR = 15

/** A phone clock off by less than this is not worth correcting. */
const CLOCK_SKEW_TOLERANCE_MS = 300_000

/** The moment of a capture time: where it was captured, not when it was sent. */
export function momentOf(capturedAt: string | Date): ReportMoment {
  const hour = hourIn(APP_TIME_ZONE, new Date(capturedAt))
  if (hour < MIDDAY_FROM_HOUR) return ReportMoment.MORNING
  if (hour < AFTERNOON_FROM_HOUR) return ReportMoment.MIDDAY
  return ReportMoment.AFTERNOON
}

/**
 * The moments of `date` (a day in Bogotá) that have begun by `now`: every one of
 * a day that is over, none of a day still to come, and today's up to the one
 * it is now. A moment that has not begun is not missing yet.
 */
export function startedMoments(date: string, now: Date): ReportMoment[] {
  const moments = Object.values(ReportMoment)
  const today = todayIn(APP_TIME_ZONE, now)
  if (date < today) return moments
  if (date > today) return []
  return moments.slice(0, moments.indexOf(momentOf(now)) + 1)
}

/**
 * The capture time with the phone's clock error taken out: the phone says what
 * time it believes it is (`clientNow`) as it sends, the server knows
 * (`serverNow`), and the difference is how far off the phone was. A clock that
 * is nearly right, or one the phone did not report, leaves the capture alone.
 */
export function correctedCapturedAt(
  capturedAt: string,
  clientNow: string | null,
  serverNow: Date,
): string {
  if (clientNow === null) return capturedAt
  const skewMs = serverNow.getTime() - new Date(clientNow).getTime()
  if (Math.abs(skewMs) < CLOCK_SKEW_TOLERANCE_MS) return capturedAt
  return new Date(new Date(capturedAt).getTime() + skewMs).toISOString()
}
