import type { ReportMoment } from '~/features/reports/types'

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
