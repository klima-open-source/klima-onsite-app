import { joinCodeStatus } from '~~/server/utils/people-repository'

/**
 * When the caller's project got its join code, or null. The code itself cannot be read — the database keeps
 * only its digest — and is shown once, when it is put (`POST`).
 */
export default defineEventHandler(async (event): Promise<{ rotatedAt: string | null }> => {
  event.context.requirePermission('people:code')

  return { rotatedAt: await joinCodeStatus(event) }
})
