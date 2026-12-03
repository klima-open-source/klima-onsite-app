/**
 * The daily read of Solarverso: `vercel.json` calls `/cron/solarverso` at
 * 4:00 a.m. in Colombia (9:00 UTC), and the copy it leaves in the database is
 * what the app reads all day.
 *
 * Authenticates itself like every route under `/cron` (`isScheduler`), then
 * signs in as the reminders robot — never the service role — and closes that
 * session when it ends. If Solarverso does not answer, it responds 502 and the
 * database stays as it was.
 */
import { apiError } from '~~/server/utils/api-error'
import { isScheduler } from '~~/server/utils/cron-auth'
import { botSession, endBotSession } from '~~/server/utils/reminder-bot'
import { isSolarversoConfigured } from '~~/server/utils/solarverso'
import { syncSolarverso } from '~~/server/utils/sync-solarverso'

export default defineEventHandler(async (event) => {
  if (!isScheduler(event)) throw apiError('UNAUTHORIZED', 'No autorizado.')
  if (!isSolarversoConfigured(event)) {
    throw apiError('SERVER_ERROR', 'La conexión con Solarverso no está configurada.')
  }

  const token = await botSession(event)
  try {
    return await syncSolarverso(event, token, true)
  } finally {
    await endBotSession(event, token)
  }
})
