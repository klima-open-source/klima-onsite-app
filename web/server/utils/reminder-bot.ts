/**
 * The reminders robot: a Supabase account of its own, signed in only while the
 * scheduled job runs. Never the service role — that key skips every policy.
 *
 * Its role, `robot_recordatorios`, belongs to no project and supervises
 * nothing, so its session reads no reports, projects or subscriptions. What it
 * gets is the database functions that check that role: who is pending (for a
 * moment's report, or the office report), claim their reminder before sending
 * it, give back the claim of whoever no push reached, and forget a phone the
 * push service gave up on — plus the daily copy of Solarverso. The app grants
 * the role no permission either, so signing in to the app with it opens
 * nothing. See docs/adr/0002-recordatorios-robot.md.
 */
import type { H3Event } from 'h3'
import { apiError } from '~~/server/utils/api-error'
import { logger } from '~/core/logger'
import { revokeSession, signIn } from '~~/server/utils/auth-api'

/**
 * Signs the robot in and returns its access token, for this request only: it is
 * never stored, and the next run signs in again. Close it with `endBotSession`.
 */
export async function botSession(event: H3Event): Promise<string> {
  const { reminderBotEmail, reminderBotPassword } = useRuntimeConfig(event)
  if (!reminderBotEmail || !reminderBotPassword) {
    throw apiError('SERVER_ERROR', 'Falta configurar la cuenta del robot de recordatorios.')
  }

  const { session } = await signIn(event, {
    email: reminderBotEmail,
    password: reminderBotPassword,
  })
  return session.accessToken
}

/**
 * Signs the robot out when a run ends, so the refresh token of every run does
 * not stay alive until it expires. A failure is logged and goes no further: the
 * reminders already went out, and the token dies on its own.
 */
export async function endBotSession(event: H3Event, token: string): Promise<void> {
  try {
    await revokeSession(event, token)
  } catch (err) {
    logger.error('reminders', err)
  }
}
