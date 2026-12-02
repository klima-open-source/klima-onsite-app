import { cancelMyClaim } from '~~/server/utils/people-repository'
import { requireJson, requireUser } from '~~/server/utils/request'

/**
 * «Corregir mis datos»: the account withdraws its own pending claim, to make another. It asks for no permission
 * (the account has no role) and needs a session; it sits under `/api/auth/native/claim`, so it is resolved like the
 * claim. The database looks no further than the caller's own claim, and the withdrawal counts for the day's five.
 */
export default defineEventHandler(async (event) => {
  requireUser(event)
  requireJson(event)

  await cancelMyClaim(event)

  setResponseStatus(event, 204)
  return null
})
