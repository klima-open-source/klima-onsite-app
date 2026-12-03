import { requestMyDeletion } from '~~/server/utils/access-repository'
import { noStore } from '~~/server/utils/native-client'
import { requireUser } from '~~/server/utils/request'

/**
 * The person asks, from the account of her phone, for her account to be deleted. It needs the session of a device account
 * bound to an active person (`AUTH_SESSION_ROUTES`: the session is resolved for it; the database says 403
 * `not_bound` to any other) and no body. Nothing is deleted here: the office sees the request and erases. Asking again
 * answers the time of the first request.
 */
export default defineEventHandler(async (event): Promise<{ requestedAt: string }> => {
  requireUser(event)
  const requestedAt = await requestMyDeletion(event)

  noStore(event)
  return { requestedAt }
})
