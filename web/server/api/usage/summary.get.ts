import type { UsageReport } from '~/features/usage/types'
import { DayRangeSchema } from '~/features/usage/summary'
import { parseOrRefuse } from '~~/server/utils/request'
import { loadUsageByUser, loadUsageSummary } from '~~/server/utils/usage-repository'

/** How the residents used the app from `from` to `to` (Colombian days): the totals and each one. */
export default defineEventHandler(async (event): Promise<UsageReport> => {
  event.context.requirePermission('usage:read')

  const range = parseOrRefuse(DayRangeSchema, getQuery(event))
  const [summary, byUser] = await Promise.all([
    loadUsageSummary(event, range),
    loadUsageByUser(event, range),
  ])

  return { summary, byUser }
})
