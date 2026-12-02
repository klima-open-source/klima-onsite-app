import type { ReportMoment, ReportType } from '~/features/reports/types'

/**
 * What `GET /api/reports/on-time/mine` answers: the caller's own reports on
 * time in one month — a count of the month, never a run that starts over, and
 * never anyone else's.
 */
export interface MonthOnTime {
  /** `YYYY-MM`, the month counted (Bogotá). */
  month: string
  /** The month's windows with a report of hers recorded inside, and heard. */
  onTime: number
  /** The month's windows that were hers: the ones over while she had a real project, and the ones she reported in. */
  expected: number
}

/** A stretch of time someone had a project: one assignment, from its start to its end (none while in force). */
export interface AssignedSpan {
  from: string
  until: string | null
  /** Not a test project. False too for one the person can no longer read (left more than 15 days ago). */
  realProject: boolean
}

/** One of a person's reports, as the month's count reads it. */
export interface MonthReport {
  /** The day (Bogotá) it was recorded on — not the day it arrived. */
  date: string
  /** The moment it was recorded in, as the server filed it from the capture time. */
  moment: ReportMoment
  /** Whose report it is, as the database stamped it from the sender's role. */
  type: ReportType
  /** On a project that is not a test one (false too for one the person can no longer read). */
  realProject: boolean
  /** Something was heard in it, or typed (`wasHeard`). */
  heard: boolean
}

/** How one person is doing this week, as the weekly table and the streak line show it. */
export interface ComplianceRow {
  userId: string
  fullName: string
  /** The project they work on now. */
  projectCode: string
  /** Moments of the week so far, Monday to Saturday, with at least one report of theirs. */
  covered: number
  /** The week's moments that were theirs to report: 18, fewer for whoever started mid-week. */
  possible: number
  /** Working days in a row with the three moments; today counts once it is full. */
  streak: number
  /** The moments today has so far. */
  todayMoments: ReportMoment[]
}

/** What `/api/compliance` answers: everyone's row, and the caller's own when they have one. */
export interface ComplianceTable {
  me: ComplianceRow | null
  rows: ComplianceRow[]
}
