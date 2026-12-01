import type { NativeSessionResponse } from '~/features/auth/types'
import { logger } from '~/core/logger'
import { NativeRefreshSchema } from '~/features/auth/schemas'
import { apiError } from '~~/server/utils/api-error'
import { isRejectedRefresh, refreshSession } from '~~/server/utils/auth-api'
import {
  MESSAGE_SESSION_EXPIRED,
  MESSAGE_SESSION_UNVERIFIED,
  nativeClientConfig,
  noStore,
} from '~~/server/utils/native-client'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Trades the app's refresh token for a new pair. Only a refusal from Supabase
 * is a 401 — the app reads that as "sign in again". Anything else is an
 * outage, a 503 that keeps the session and everything queued behind it.
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse> => {
  requireJson(event)
  const { refreshToken } = parseOrRefuse(NativeRefreshSchema, await readBody(event))

  try {
    const { user, session } = await refreshSession(event, refreshToken)
    noStore(event)
    return {
      user,
      session,
      client: nativeClientConfig(event, user),
    } satisfies NativeSessionResponse
  } catch (err) {
    if (isRejectedRefresh(err)) throw apiError('UNAUTHORIZED', MESSAGE_SESSION_EXPIRED)
    logger.error('auth', err)
    throw apiError('NETWORK', MESSAGE_SESSION_UNVERIFIED)
  }
})
