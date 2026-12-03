import type { MonthOnTime } from '~/features/ranking/types'
import { z } from 'zod'
import { monthAt, monthOnTime } from '~/features/ranking/on-time'
import { reportTypeOf } from '~/features/reports/checklist'
import {
  listMyAccountIds,
  listMyMonthAssignments,
  listMyMonthReports,
} from '~~/server/utils/reports-repository'
import { CalendarMonthSchema, parseOrRefuse, requireUser } from '~~/server/utils/request'

const QuerySchema = z.object({
  month: CalendarMonthSchema.optional(),
})

/**
 * Reportes a tiempo: the caller's own count for `month` (`YYYY-MM`; this one
 * in Bogotá when none is named) — how many of the windows that were hers she
 * reported in on time, out of how many (`monthOnTime`). Whose it is comes from
 * the session alone — her phones and the accounts joined to her are all hers —, and so does the report her role sends; nothing in the
 * request names a person, and nobody reads anyone else's numbers here.
 */
export default defineEventHandler(async (event): Promise<MonthOnTime> => {
  event.context.requirePermission('reports:create')

  const user = requireUser(event)
  const now = new Date()
  const { month = monthAt(now) } = parseOrRefuse(QuerySchema, getQuery(event))

  const accountIds = await listMyAccountIds(event)
  const [assigned, reports] = await Promise.all([
    listMyMonthAssignments(event, accountIds, month),
    listMyMonthReports(event, accountIds, month),
  ])
  return monthOnTime({ month, type: reportTypeOf(user.role), now, assigned, reports })
})
