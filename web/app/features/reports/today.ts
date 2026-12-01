/**
 * What the phone already knows about the reports of the day, read from the
 * outbox so it works with no signal: the report the resident is still
 * recording, the ones finished today, and the words the screen says about them.
 *
 * Nothing here asks for a moment or a day to pick a report by: a report is the
 * one being recorded until it is sent or left for half an hour, and its moment
 * is its first capture's — the same rule the server applies.
 */
import type { OutboxEntry } from '~/features/reports/outbox'
import type { GeoPoint, ReportSubmission } from '~/features/reports/schemas'
import { APP_TIME_ZONE } from '~/config/app'
import { REPORT_MOMENT_NAMES } from '~/features/reports/labels'
import { momentOf } from '~/features/reports/moments'
import { isReadyToPublish, isWaiting, SyncStage } from '~/features/reports/outbox'
import type { ReportMoment } from '~/features/reports/types'
import { dayAndMonth, timeOfDay, todayIn, weekdayName } from '~/utils/date'
import { capitalize } from '~/utils/string'

/** A report finished today, as the list of today's reports shows it. */
export interface TodayReport {
  id: string
  capturedAt: string
  moment: ReportMoment
  /** Finished on the phone and not yet out: waiting for signal, or for its turn. */
  waiting: boolean
}

/** The day on site a report belongs to: its first capture's, as the server files it. */
function dayOf(entry: OutboxEntry): string {
  return todayIn(APP_TIME_ZONE, new Date(entry.submission.capturedAt))
}

/**
 * The report the resident is still recording for the project, if any: reopening
 * the app picks it up where they left it — across 11:00 or midnight alike. Not
 * one the server refused (adding to it would be refused again), not one of
 * another project (it goes out as it is), and not one left for half an hour
 * (it goes out on its own, and the next capture opens a new one).
 */
export function entryInProgress(
  entries: readonly OutboxEntry[],
  projectId: string,
  now: Date,
): OutboxEntry | undefined {
  return entries
    .filter(
      (entry) =>
        entry.capturing === true &&
        entry.stage !== SyncStage.REJECTED &&
        entry.submission.projectId === projectId &&
        !isReadyToPublish(entry, now),
    )
    .sort((a, b) => b.submission.capturedAt.localeCompare(a.submission.capturedAt))[0]
}

/**
 * The reports of the project finished on `today` — sent, or waiting to go out —
 * oldest first, as of `now`. A report left half an hour counts as finished
 * even before it goes out: without signal it waits on the phone, and the
 * screen must not lose it. One still being recorded, or refused, is not.
 */
export function sentToday(
  entries: readonly OutboxEntry[],
  projectId: string,
  today: string,
  now: Date,
): TodayReport[] {
  return entries
    .filter(
      (entry) =>
        isReadyToPublish(entry, now) &&
        entry.stage !== SyncStage.REJECTED &&
        entry.submission.projectId === projectId &&
        dayOf(entry) === today,
    )
    .sort((a, b) => a.submission.capturedAt.localeCompare(b.submission.capturedAt))
    .map((entry) => ({
      id: entry.submission.id,
      capturedAt: entry.submission.capturedAt,
      moment: momentOf(entry.submission.capturedAt),
      waiting: isWaiting(entry),
    }))
}

/**
 * The line under the project. Before any report today, the day and the report
 * `now` belongs to: «Lunes 30 de noviembre · reporte de la mañana». After, how
 * many went out and when the last one did: «Hoy llevas 2 reportes · último
 * 10:15 a. m.». `reports` as `sentToday` gives them, oldest first.
 */
export function whenLine(now: Date, reports: readonly TodayReport[]): string {
  const last = reports.at(-1)
  if (!last) {
    const day = `${capitalize(weekdayName(now, APP_TIME_ZONE))} ${dayAndMonth(now, APP_TIME_ZONE)}`
    return `${day} · ${REPORT_MOMENT_NAMES[momentOf(now)]}`
  }
  const count = reports.length === 1 ? '1 reporte' : `${reports.length} reportes`
  return `Hoy llevas ${count} · último ${timeOfDay(last.capturedAt, APP_TIME_ZONE)}`
}

/**
 * A new report, filed by the instant its first capture began — the tap on
 * AUDIO, the camera opening — not by when that capture was saved: a recording
 * started at 10:58 and stopped at 11:01 is a morning report. No moment and no
 * day of its own: the server names both from `capturedAt`; `reportDate` is
 * only what the type still asks for.
 */
export function newReport(
  projectId: string,
  location: GeoPoint | null,
  startedAt: Date,
): ReportSubmission {
  return {
    id: crypto.randomUUID(),
    projectId,
    reportDate: todayIn(APP_TIME_ZONE, startedAt),
    capturedAt: startedAt.toISOString(),
    weather: null,
    safetyTopic: null,
    onTrack: null,
    varianceReason: null,
    notes: null,
    tomorrowPlan: [],
    location,
    crew: [],
    activities: [],
    newBlockers: [],
    closedBlockerIds: [],
  }
}

/** «reporte de la mañana del 30 de noviembre»: a report by its moment and its day. */
export function reportName(capturedAt: string): string {
  return `${REPORT_MOMENT_NAMES[momentOf(capturedAt)]} del ${dayAndMonth(capturedAt, APP_TIME_ZONE)}`
}
