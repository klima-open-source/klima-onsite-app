import type { ComplianceTable } from '~/features/ranking/types'
import { z } from 'zod'
import { sortCompliance } from '~/features/ranking/compliance'
import { loadWeeklyCompliance } from '~~/server/utils/reports-repository'
import { CalendarDateSchema, parseOrRefuse, requireUser } from '~~/server/utils/request'

const QuerySchema = z.object({
  date: CalendarDateSchema,
})

/**
 * The weekly table for the week of `date`, up to that day: everyone with a
 * project in force, most moments covered first, and the caller's own row —
 * what the streak line under today's reports says.
 */
export default defineEventHandler(async (event): Promise<ComplianceTable> => {
  event.context.requirePermission('ranking:read')

  const user = requireUser(event)
  const { date } = parseOrRefuse(QuerySchema, getQuery(event))

  const rows = sortCompliance(await loadWeeklyCompliance(event, date))
  return { me: rows.find((row) => row.userId === user.id) ?? null, rows }
})
