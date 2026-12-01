import type { DayText } from '~/features/reports/types'
import { z } from 'zod'
import { formatDayMessage } from '~/features/reports/discord-message'
import { loadProjectDay } from '~~/server/utils/reports-repository'
import { CalendarDateSchema, parseOrRefuse } from '~~/server/utils/request'

const QuerySchema = z.object({
  projectId: z.guid('Identificador inválido.'),
  date: CalendarDateSchema,
})

/**
 * A project's day — its terrain's — as its Discord message tells it, but
 * whole: what the thread shortens when the day does not fit is read here. The
 * database decides who reads which project — a regional leader, only her
 * region's.
 */
export default defineEventHandler(async (event): Promise<DayText> => {
  event.context.requirePermission('board:read')

  const { projectId, date } = parseOrRefuse(QuerySchema, getQuery(event))
  const { day } = await loadProjectDay(event, projectId, date)

  return { text: formatDayMessage({ ...day, now: new Date() }, Number.POSITIVE_INFINITY) }
})
