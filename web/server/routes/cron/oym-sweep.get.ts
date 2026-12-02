/**
 * The daily sweep of O&M visits: `vercel.json` calls `/cron/oym-sweep` at 5:30 a.m. in Colombia (10:30 UTC).
 * It closes what was left open, evaluates the alerts and posts them to the auditors' private channel,
 * publishes what nobody published, and posts the record's head and yesterday's summary
 * (`server/utils/sweep-visits.ts`).
 *
 * Authenticates itself like every route under `/cron` (`isScheduler`), and runs as the reminders robot — never
 * the service role. It answers what it did, in numbers: never who, never what.
 */
import { apiError } from '~~/server/utils/api-error'
import { isScheduler } from '~~/server/utils/cron-auth'
import { sweepVisits } from '~~/server/utils/sweep-visits'

export default defineEventHandler(async (event) => {
  if (!isScheduler(event)) throw apiError('UNAUTHORIZED', 'No autorizado.')

  return sweepVisits(event, new Date())
})
