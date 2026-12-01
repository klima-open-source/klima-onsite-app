/**
 * The scheduled job behind the reminders of each moment's report: `vercel.json`
 * calls it Monday to Saturday, `/cron/reminders/manana` at 8:30 a.m.,
 * `/cron/reminders/mediodia` at 12:30 p.m. and `/cron/reminders/tarde` at
 * 5:00 p.m. (Colombia). The moment is a path segment, not a query: a scheduler
 * is not guaranteed to keep a query string.
 *
 * Not under `/api`: no session ever reaches it, so it is a public route (see
 * `AUTH_PUBLIC_ROUTE_PREFIXES`) that authenticates itself instead. Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`; anything else gets a bare 401.
 */
import { z } from 'zod'
import { ReportMoment } from '~/features/reports/types'
import { apiError } from '~~/server/utils/api-error'
import { isScheduler } from '~~/server/utils/cron-auth'
import { parseOrRefuse } from '~~/server/utils/request'
import { sendReminders } from '~~/server/utils/send-reminders'

const MomentSchema = z.enum(ReportMoment, 'Momento inválido.')

export default defineEventHandler(async (event) => {
  if (!isScheduler(event)) throw apiError('UNAUTHORIZED', 'No autorizado.')

  const moment = parseOrRefuse(MomentSchema, getRouterParam(event, 'moment'))

  return sendReminders(event, moment)
})
