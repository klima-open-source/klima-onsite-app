/**
 * The weekly table, as the server adds it up for today in Bogotá: everyone's
 * row and the signed-in person's own, for `/ranking` and for the streak line
 * under today's reports. Needs signal: without it there is nothing to show.
 */
import type { ComplianceTable } from '~/features/ranking/types'
import { APP_TIME_ZONE } from '~/config/app'
import { ReportsService } from '~/features/reports/services/reports'

export function useCompliance() {
  const table = useQuery<ComplianceTable>()
  const service = new ReportsService()

  function load(): Promise<void> {
    return table.run(() => service.loadCompliance(todayIn(APP_TIME_ZONE)))
  }

  return { table, load }
}
