/**
 * Reportes a tiempo: for one person and one month, how many of the reports
 * that were hers to send she recorded in time, out of how many. A count of the
 * month, never a run that starts over: a window missed costs that window and
 * nothing before it (identidad §R.5, with the owner's ruling against streaks).
 *
 * - **A window** is what a report type owes each working day, Monday to
 *   Saturday (Sundays neither count nor add), but national holidays
 *   (`isColombianHoliday`): the site's report, one in each
 *   moment; the SST's, the morning and the afternoon; the store's, one a day
 *   from 11:00 (midday or afternoon). The reminders' windows
 *   (`pending_moment_reminders`).
 * - **On time**: a report of her type, heard (`wasHeard`), on a real project,
 *   recorded inside the window. The day and the moment are the capture's, as
 *   the server filed them — so one saved without signal before the window
 *   closed counts, however late it arrived; one recorded in the next moment
 *   counts for that one, never for the one it missed.
 * - **Expected**, as the weekly table's `possible`: the windows she had a real
 *   project during (from the moment it began to the moment it ended), and any
 *   she reported in. Only windows that are over: the one in progress is not
 *   missing yet, and counts once it has its report. A national holiday owes
 *   nothing; a report on one counts on time and adds its window, so working
 *   a holiday never lowers the count and is never ignored.
 *
 * This is the personal number's own rule: the weekly table and the reminders
 * do not know holidays. Site stoppages still count as working days: the app
 * has no list of them yet.
 */
import type { AssignedSpan, MonthOnTime, MonthReport } from '~/features/ranking/types'
import { APP_TIME_ZONE } from '~/config/app'
import { momentOf } from '~/features/reports/moments'
import { isInaudible } from '~/features/reports/review'
import { ReportMoment, ReportType } from '~/features/reports/types'
import { addDays, todayIn } from '~/utils/date'
import { isColombianHoliday } from '~/utils/holidays'

const { MORNING, MIDDAY, AFTERNOON } = ReportMoment

/** Each working day's windows by report type, each a run of moments in the day's order. */
const DAY_WINDOWS: Record<ReportType, ReadonlyArray<readonly ReportMoment[]>> = {
  [ReportType.SITE]: [[MORNING], [MIDDAY], [AFTERNOON]],
  [ReportType.SAFETY]: [[MORNING], [AFTERNOON]],
  [ReportType.STORE]: [[MIDDAY, AFTERNOON]],
}

const MOMENTS = Object.values(ReportMoment)

/** Sunday, as `getUTCDay` counts it on a calendar date: no report is due. */
const SUNDAY = 0

/** A moment of a day, comparable in time order: the day, then the moment within it. */
interface Slot {
  date: string
  moment: ReportMoment
}

function compareSlots(a: Slot, b: Slot): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  return MOMENTS.indexOf(a.moment) - MOMENTS.indexOf(b.moment)
}

function slotOf(instant: string | Date): Slot {
  return { date: todayIn(APP_TIME_ZONE, new Date(instant)), moment: momentOf(instant) }
}

/** A span on a real project, from the moment it began to the moment it ended (none while in force). */
interface SpanSlots {
  from: Slot
  until: Slot | null
}

function realSpans(spans: readonly AssignedSpan[]): SpanSlots[] {
  return spans
    .filter((span) => span.realProject)
    .map((span) => ({
      from: slotOf(span.from),
      until: span.until === null ? null : slotOf(span.until),
    }))
}

function isAssignedDuring(spans: readonly SpanSlots[], slot: Slot): boolean {
  return spans.some(
    (span) =>
      compareSlots(slot, span.from) >= 0 &&
      (span.until === null || compareSlots(slot, span.until) <= 0),
  )
}

function isSunday(date: string): boolean {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === SUNDAY
}

/** The days of `YYYY-MM`, in order. */
function daysOf(month: string): string[] {
  const days: string[] = []
  for (let day = `${month}-01`; day.startsWith(month); day = addDays(day, 1)) days.push(day)
  return days
}

/** `YYYY-MM-DD` → its `YYYY-MM`. */
const MONTH_LENGTH = 7

/** The month (`YYYY-MM`) it is at `now` in Bogotá: in UTC, the last evening of a month is already the next. */
export function monthAt(now: Date): string {
  return todayIn(APP_TIME_ZONE, now).slice(0, MONTH_LENGTH)
}

/** The first and the last day of `YYYY-MM`, and the first of the month after. */
export function monthRange(month: string): { first: string; last: string; next: string } {
  const days = daysOf(month)
  const first = days[0] ?? `${month}-01`
  const last = days[days.length - 1] ?? first
  return { first, last, next: addDays(last, 1) }
}

const slotKey = (slot: Slot) => `${slot.date}|${slot.moment}`

/** The month's count for one person whose reports are of `type`, as it stands at `now`. */
export function monthOnTime(input: {
  month: string
  type: ReportType
  now: Date
  assigned: readonly AssignedSpan[]
  reports: readonly MonthReport[]
}): MonthOnTime {
  const now = slotOf(input.now)
  const assigned = realSpans(input.assigned)
  const sent = new Set(
    input.reports
      .filter((report) => report.heard && report.realProject && report.type === input.type)
      .map((report) => slotKey({ date: report.date, moment: report.moment })),
  )

  let onTime = 0
  let expected = 0
  for (const date of daysOf(input.month)) {
    if (date > now.date) break
    if (isSunday(date)) continue
    const owed = !isColombianHoliday(date)
    for (const window of DAY_WINDOWS[input.type]) {
      const slots = window.map((moment) => ({ date, moment }))
      if (slots.some((slot) => sent.has(slotKey(slot)))) {
        onTime += 1
        expected += 1
      } else if (
        owed &&
        slots.every((slot) => compareSlots(slot, now) < 0) &&
        slots.some((slot) => isAssignedDuring(assigned, slot))
      ) {
        expected += 1
      }
    }
  }
  return { month: input.month, onTime, expected }
}

/** What says whether a report was heard. */
export interface HeardEvidence {
  /** When a review last saved what it heard: never for silence or noise. */
  extractedAt: string | null
  /** What she typed instead of speaking. */
  residentText: string | null
  /** The last review could not be done. */
  extractionFailed: boolean
  /** Its voice notes' transcripts. */
  transcripts: readonly string[]
}

/**
 * Whether only its voice notes can tell: nothing saved by a review, nothing
 * typed, and the review could not be done. A review that ran and saved
 * nothing heard silence or noise, whatever the notes say.
 */
export function hangsOnTranscripts(report: Omit<HeardEvidence, 'transcripts'>): boolean {
  return report.extractedAt === null && !report.residentText?.trim() && report.extractionFailed
}

/**
 * A report counts only once it was heard: its review saved what it heard,
 * she typed it — or, when the review could not be done, its notes say more
 * than next to nothing (`isInaudible`). An empty or inaudible audio never counts.
 */
export function wasHeard(report: HeardEvidence): boolean {
  if (report.extractedAt !== null || report.residentText?.trim()) return true
  return (
    hangsOnTranscripts(report) &&
    report.transcripts.length > 0 &&
    !isInaudible(report.transcripts, null)
  )
}
