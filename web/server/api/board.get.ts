import type { BoardRow } from '~/features/reports/types'
import { z } from 'zod'
import { dropIdleOperatingFarms, toBoardRows } from '~/features/reports/board'
import { operatingFarmCodesOrNone } from '~~/server/utils/operating-farms'
import { loadDayBoard } from '~~/server/utils/reports-repository'
import { CalendarDateSchema, parseOrRefuse } from '~~/server/utils/request'

const QuerySchema = z.object({
  date: CalendarDateSchema,
})

/** Each terrain the user may see — a project alone, or the projects of a site — with its three moments of the given day. A farm that already operates shows only with people or a report. */
export default defineEventHandler(async (event): Promise<BoardRow[]> => {
  event.context.requirePermission('board:read')

  const { date } = parseOrRefuse(QuerySchema, getQuery(event))

  const [rows, operating] = await Promise.all([
    loadDayBoard(event, date),
    operatingFarmCodesOrNone(event),
  ])

  return dropIdleOperatingFarms(toBoardRows(rows), operating)
})
