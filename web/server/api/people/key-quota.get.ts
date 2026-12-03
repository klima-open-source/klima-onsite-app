import type { KeyQuota } from '~/features/people/types'
import { loadKeyQuota } from '~~/server/utils/people-repository'

/** How many one-time keys the caller handed out today and the daily cap, so the screen can warn before it is reached. */
export default defineEventHandler(async (event): Promise<KeyQuota> => {
  event.context.requirePermission('people:register')

  return loadKeyQuota(event)
})
