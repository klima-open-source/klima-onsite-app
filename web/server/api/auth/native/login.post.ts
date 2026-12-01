import type { NativeSessionResponse } from '~/features/auth/types'
import { logger } from '~/core/logger'
import { LoginSchema } from '~/features/auth/schemas'
import { signIn } from '~~/server/utils/auth-api'
import { nativeClientConfig, nativeError, noStore } from '~~/server/utils/native-client'
import { requireJson } from '~~/server/utils/request'

/**
 * Sign-in for the native app: the same credentials check as `/api/auth/login`,
 * but the tokens come back in the body instead of in cookies, because the app
 * keeps them in the Keychain/Keystore. Nothing here sets a cookie.
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse | object> => {
  requireJson(event)
  const parsed = LoginSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    return nativeError(
      event,
      400,
      'BAD_REQUEST',
      parsed.error.issues[0]?.message ?? 'Datos inválidos.',
    )
  }

  try {
    const { user, session } = await signIn(event, parsed.data)
    noStore(event)
    return { user, session, client: nativeClientConfig(event, user) }
  } catch (err) {
    logger.error('auth', err)
    // Deliberately vague: telling them which half was wrong enumerates accounts.
    return nativeError(event, 401, 'UNAUTHORIZED', 'Correo o contraseña incorrectos.')
  }
})
