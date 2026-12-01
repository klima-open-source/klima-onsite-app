import type { NativeSessionResponse } from '~/features/auth/types'
import { logger } from '~/core/logger'
import { LoginSchema } from '~/features/auth/schemas'
import { apiError } from '~~/server/utils/api-error'
import { isRejectedRefresh, signIn } from '~~/server/utils/auth-api'
import {
  MESSAGE_BAD_CREDENTIALS,
  MESSAGE_SERVER_UNREACHABLE,
  nativeClientConfig,
  noStore,
} from '~~/server/utils/native-client'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Sign-in for the native app: the same credentials check as `/api/auth/login`,
 * but the tokens come back in the body instead of in cookies, because the app
 * keeps them in the Keychain/Keystore. Nothing here sets a cookie.
 *
 * Unlike the web route, an outage is not "wrong password": only Supabase
 * refusing the credentials is a 401; anything else is a 503 the app can retry.
 */
export default defineEventHandler(async (event): Promise<NativeSessionResponse> => {
  requireJson(event)
  const credentials = parseOrRefuse(LoginSchema, await readBody(event))

  try {
    const { user, session } = await signIn(event, credentials)
    noStore(event)
    return {
      user,
      session,
      client: nativeClientConfig(event, user),
    } satisfies NativeSessionResponse
  } catch (err) {
    logger.error('auth', err)
    // Deliberately vague: telling them which half was wrong enumerates accounts.
    if (isRejectedRefresh(err)) throw apiError('UNAUTHORIZED', MESSAGE_BAD_CREDENTIALS)
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
  }
})
