import type { ScheduleOverview } from '~/features/schedule/types'
import { z } from 'zod'
import { compareSchedule } from '~/features/schedule/compare'
import { loadFieldStatus, loadSolarversoSnapshots } from '~~/server/utils/reports-repository'
import { CalendarDateSchema, parseOrRefuse } from '~~/server/utils/request'

const QuerySchema = z.object({
  date: CalendarDateSchema,
})

/**
 * Field reports next to the Solarverso schedule, project by project, with the
 * gaps between them named. The schedule side is the copy the daily job left in
 * the database, with the time it was read: this never waits for Solarverso.
 * Before the first read it answers with the field side only.
 */
export default defineEventHandler(async (event): Promise<ScheduleOverview> => {
  event.context.requirePermission('board:read')

  const { date } = parseOrRefuse(QuerySchema, getQuery(event))
  const [field, solarverso] = await Promise.all([
    loadFieldStatus(event, date),
    loadSolarversoSnapshots(event),
  ])

  return {
    syncedAt: solarverso.syncedAt,
    rows: compareSchedule(field, solarverso.syncedAt ? solarverso.projects : null, date),
  }
})
