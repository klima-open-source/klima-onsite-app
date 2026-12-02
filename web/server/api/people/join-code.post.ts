import { RotateCodeSchema } from '~/features/people/schemas'
import { noStore } from '~~/server/utils/native-client'
import { rotateJoinCode } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Puts a new code on a project — the caller's own, or the one the office names — and answers it. This answer is the
 * one time anyone sees the code: the server does not keep it, log it or cache it, and the old one stops working at
 * once, which is also how a wave of claims with a leaked code is cut.
 */
export default defineEventHandler(async (event): Promise<{ code: string }> => {
  event.context.requirePermission('people:code')

  requireJson(event)
  const { projectId } = parseOrRefuse(RotateCodeSchema, (await readBody(event)) ?? {})
  const code = await rotateJoinCode(event, projectId)

  noStore(event)
  return { code }
})
