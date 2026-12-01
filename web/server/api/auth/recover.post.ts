import { requireJson } from '~~/server/utils/request'
import { AUTH_NEW_PASSWORD_PATH } from '~/config/app'
import { logger } from '~/core/logger'
import { RecoverSchema } from '~/features/auth/schemas'
import { requestPasswordReset } from '~~/server/utils/auth-api'

/**
 * Sends the email with the link to choose a password.
 *
 * Answers the same whether or not the address has an account, and whether or
 * not the email could be sent: any difference would tell a stranger which
 * addresses are registered.
 */
export default defineEventHandler(async (event) => {
  requireJson(event)
  const parsed = RecoverSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    setResponseStatus(event, 400)
    return { status: 'BAD_REQUEST', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' }
  }

  try {
    const { origin } = getRequestURL(event)
    await requestPasswordReset(event, parsed.data.email, `${origin}${AUTH_NEW_PASSWORD_PATH}`)
  } catch (err) {
    logger.error('auth', err)
  }

  setResponseStatus(event, 204)
  return null
})
