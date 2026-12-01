/**
 * The office's board: one row per terrain — a project alone, or the projects
 * that share a piece of land — with its three moments of the day. Pure: the
 * database adds the day up (`project_day_board`), the server hands the rows
 * over, and the page orders, filters and names them with these.
 */
import type { Region } from '~/features/assignments/types'
import type { BoardMomentRow, BoardRow, MomentCell } from '~/features/reports/types'
import { APP_TIME_ZONE } from '~/config/app'
import { startedMoments } from '~/features/reports/moments'
import { ReportMoment } from '~/features/reports/types'
import { todayIn } from '~/utils/date'

function noMoments(): Record<ReportMoment, MomentCell | null> {
  return {
    [ReportMoment.MORNING]: null,
    [ReportMoment.MIDDAY]: null,
    [ReportMoment.AFTERNOON]: null,
  }
}

/** The database's rows, one per terrain and moment, as one row per terrain, in the order given. */
export function toBoardRows(rows: readonly BoardMomentRow[]): BoardRow[] {
  const byProject = new Map<string, BoardRow>()

  for (const row of rows) {
    let project = byProject.get(row.projectId)
    if (!project) {
      project = {
        projectId: row.projectId,
        code: row.code,
        name: row.name,
        region: row.region,
        assignees: row.assignees,
        moments: noMoments(),
        openBlockers: row.openBlockers,
        siteCodes: row.siteCodes,
      }
      byProject.set(row.projectId, project)
    }
    if (row.moment && row.lastAt && row.lastBy && row.lastSiteStatus) {
      project.moments[row.moment] = {
        reports: row.reports,
        lastAt: row.lastAt,
        lastBy: row.lastBy,
        siteStatus: row.lastSiteStatus,
      }
    }
  }

  return [...byProject.values()]
}

/**
 * What the board calls a row: «0054 · Magangué Occidente» for a project alone,
 * «Magangué Occidente · 0054, 0055, 0056» for a terrain — the name of its
 * lowest code, and every code.
 */
export function boardLabel(row: Pick<BoardRow, 'code' | 'name' | 'siteCodes'>): string {
  return row.siteCodes.length > 1
    ? `${row.name} · ${row.siteCodes.join(', ')}`
    : `${row.code} · ${row.name}`
}

/**
 * The moments of `date` that have begun by `now` and that the project has no
 * report for. A project nobody works on is never missing anything.
 */
export function missingMoments(row: BoardRow, date: string, now: Date): ReportMoment[] {
  if (row.assignees.length === 0) return []
  return startedMoments(date, now).filter((moment) => row.moments[moment] === null)
}

/**
 * Projects missing a moment that has begun first, then by code. `date` is the
 * board's day; today's, unless another is given.
 */
export function sortBoard(
  rows: readonly BoardRow[],
  now: Date,
  date = todayIn(APP_TIME_ZONE, now),
): BoardRow[] {
  const missing = (row: BoardRow) => (missingMoments(row, date, now).length > 0 ? 0 : 1)
  return [...rows].sort((a, b) => missing(a) - missing(b) || a.code.localeCompare(b.code))
}

/** The projects of one region; every project when none is chosen. */
export function filterByRegion(rows: readonly BoardRow[], region: Region | null): BoardRow[] {
  return region === null ? [...rows] : rows.filter((row) => row.region === region)
}

/**
 * A farm that already operates and has nobody and nothing to say: the screens
 * that list works leave it out. Whoever lists projects asks here.
 */
export function isIdleOperatingFarm(operates: boolean, people: number, reports: number): boolean {
  return operates && people === 0 && reports === 0
}

/**
 * The board keeps a farm that already operates only if someone is assigned to
 * its terrain or reported today: the farms Solarverso brings in are not works.
 * A terrain goes only when every project of it is such a farm (`operating` has
 * the codes of those that operate): one that is in works keeps its row.
 */
export function dropIdleOperatingFarms(
  rows: readonly BoardRow[],
  operating: ReadonlySet<string>,
): BoardRow[] {
  return rows.filter(
    (row) =>
      !isIdleOperatingFarm(
        row.siteCodes.length > 0 && row.siteCodes.every((code) => operating.has(code)),
        row.assignees.length,
        Object.values(row.moments).filter((moment) => moment !== null).length,
      ),
  )
}
