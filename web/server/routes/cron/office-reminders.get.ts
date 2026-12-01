/**
 * The scheduled job behind the office report's reminder: `vercel.json` calls it
 * on Mondays, Wednesdays and Fridays at 3:00 p.m. in Colombia (20:00 UTC). On
 * any other day it answers with zeros and sends nothing.
 *
 * Authenticates itself like every route under `/cron` (`isScheduler`), then
 * runs as the reminders robot — never the service role.
 */
import { apiError } from '~~/server/utils/api-error'
import { isScheduler } from '~~/server/utils/cron-auth'
import { sendOfficeReminders } from '~~/server/utils/send-reminders'

export default defineEventHandler(async (event) => {
  if (!isScheduler(event)) throw apiError('UNAUTHORIZED', 'No autorizado.')

  return sendOfficeReminders(event)
})
