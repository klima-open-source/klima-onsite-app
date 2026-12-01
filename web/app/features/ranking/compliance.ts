/**
 * The weekly table and the streak, in place of the old ranking.
 *
 * A week has 18 reports to send — morning, midday and afternoon, Monday to
 * Saturday — and what counts is each moment with at least one report, however
 * many and wherever they were sent from. The database adds it up
 * (`weekly_compliance`); this is how the screens order it and put it in words.
 */
import type { ComplianceRow } from '~/features/ranking/types'
import { ReportMoment } from '~/features/reports/types'

/** Three moments a day, Monday to Saturday. */
export const WEEKLY_POSSIBLE = 18

const MOMENTS_PER_DAY = Object.values(ReportMoment).length

/** Most moments covered first; a tie goes to the longer streak, then to the name. */
export function sortCompliance(rows: readonly ComplianceRow[]): ComplianceRow[] {
  return [...rows].sort(
    (a, b) =>
      b.covered - a.covered || b.streak - a.streak || a.fullName.localeCompare(b.fullName, 'es'),
  )
}

function fullDays(count: number): string {
  return count === 1 ? '1 día completo' : `${count} días completos`
}

/**
 * The line under today's reports: «Día completo. Racha: 4 días completos.»
 * once the three moments are in, «Hoy llevas 2 de 3. Racha: 2 días completos.»
 * before; without a streak, only how the day goes.
 */
export function streakLine(row: Pick<ComplianceRow, 'streak' | 'todayMoments'>): string {
  const today = new Set(row.todayMoments).size
  const day =
    today >= MOMENTS_PER_DAY ? 'Día completo.' : `Hoy llevas ${today} de ${MOMENTS_PER_DAY}.`
  return row.streak > 0 ? `${day} Racha: ${fullDays(row.streak)}.` : day
}
