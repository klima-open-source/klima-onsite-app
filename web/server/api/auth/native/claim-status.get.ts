import type { ClaimStatusResponse } from '~/features/auth/types'
import { loadAccountStatus } from '~~/server/utils/account-repository'
import { noStore } from '~~/server/utils/native-client'
import { requireAccessToken, requireUser } from '~~/server/utils/request'

/**
 * Where the account stands, for a phone waiting for its approval: it asks here instead of renewing its session. The
 * role itself comes with the next renewal. Like the claim, it asks for no permission (the account has no role) and
 * needs a session; it is in `AUTH_SESSION_ROUTES` for that.
 */
export default defineEventHandler(async (event): Promise<ClaimStatusResponse> => {
  const user = requireUser(event)
  const accessToken = requireAccessToken(event)

  const account = await loadAccountStatus(event, user, accessToken)
  noStore(event)
  return { account }
})
