import type { ClaimSettings } from '~/features/people/types'
import { loadClaimSettings } from '~~/server/utils/people-repository'

/** Whether claims are open, whether the project's code is required, and the limits of the queue: the office. */
export default defineEventHandler(async (event): Promise<ClaimSettings> => {
  event.context.requirePermission('people:settings')

  return loadClaimSettings(event)
})
