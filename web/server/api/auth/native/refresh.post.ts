import type { NativeSessionResponse } from '~/features/auth/types'
import { logger } from '~/core/logger'
import { NativeRefreshSchema } from '~/features/auth/schemas'
import { isRejectedRefresh, refreshSession } from '~~/server/utils/auth-api'
import { nativeClientConfig, nativeError, noStore } from '~~/server/utils/native-client'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Trades the app's refresh token for a new pair. Only a refusal from Supabase
 * is a 401 — the app reads that as "sign in again". Anything else is an
 * outage, a 503 that keeps the session and everything queued behind it.
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse | object> => {
  requireJson(event)
  const { refreshToken } = parseOrRefuse(NativeRefreshSchema, await readBody(event))

  try {
    const { user, session } = await refreshSession(event, refreshToken)
    noStore(event)
    return { user, session, client: nativeClientConfig(event, user) }
  } catch (err) {
    if (isRejectedRefresh(err)) {
      return nativeError(event, 401, 'UNAUTHORIZED', 'Tu sesión venció. Inicia sesión de nuevo.')
    }
    logger.error('auth', err)
    return nativeError(
      event,
      503,
      'NETWORK',
      'No pudimos verificar tu sesión. Intenta de nuevo en un momento.',
    )
  }
})
