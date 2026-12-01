import { logger } from '~/core/logger'
import { revokeSession } from '~~/server/utils/auth-api'
import { getBearerToken } from '~~/server/utils/session'

/**
 * Ends this one session on Supabase. Always 204: the phone is signing out
 * whatever happens here, and a token that is already dead has nothing left to
 * revoke. POST only, so a link prefetch cannot sign anyone out.
 */
export default defineEventHandler(async (event) => {
  const token = getBearerToken(event)
  if (token) {
    try {
      await revokeSession(event, token)
    } catch (err) {
      logger.error('auth', err)
    }
  }

  setResponseStatus(event, 204)
  return null
})
