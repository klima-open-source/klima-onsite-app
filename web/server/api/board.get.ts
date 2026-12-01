import type { BoardRow } from '~/features/reports/types'
import { z } from 'zod'
import { toBoardRows } from '~/features/reports/board'
import { loadDayBoard } from '~~/server/utils/reports-repository'
import { CalendarDateSchema, parseOrRefuse } from '~~/server/utils/request'

const QuerySchema = z.object({
  date: CalendarDateSchema,
})

/** Each terrain the user may see — a project alone, or the projects of a site — with its three moments of the given day. */
export default defineEventHandler(async (event): Promise<BoardRow[]> => {
  event.context.requirePermission('board:read')

  const { date } = parseOrRefuse(QuerySchema, getQuery(event))

  return toBoardRows(await loadDayBoard(event, date))
})
