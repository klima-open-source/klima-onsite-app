import { requireJson } from '~~/server/utils/request'
import { logger } from '~/core/logger'
import { SetPasswordSchema } from '~/features/auth/schemas'
import { setPassword } from '~~/server/utils/auth-api'
import { setAuthSession } from '~~/server/utils/session'

/**
 * Finishes a password link. The link carries a short-lived session for its
 * owner; with it the password is set, and that same session becomes the app's
 * — so the person lands signed in instead of at a login form.
 */
export default defineEventHandler(async (event) => {
  requireJson(event)
  const parsed = SetPasswordSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    setResponseStatus(event, 400)
    return { status: 'BAD_REQUEST', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' }
  }

  const { accessToken, refreshToken, password } = parsed.data

  try {
    const user = await setPassword(event, accessToken, password)
    setAuthSession(event, { accessToken, refreshToken })
    return { user }
  } catch (err) {
    logger.error('auth', err)
    setResponseStatus(event, 401)
    return {
      status: 'UNAUTHORIZED',
      message: 'El enlace venció o ya se usó. Pide uno nuevo desde la pantalla de inicio.',
    }
  }
})
