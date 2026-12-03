import { UnlinkAccountSchema } from '~/features/people/schemas'
import type { UnlinkReport } from '~/features/people/types'
import { UnlinkOutcome } from '~/features/people/types'
import { apiError } from '~~/server/utils/api-error'
import { unlinkPersonAccount } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

/**
 * Takes an email account away from a person (the office only): its rows stop being part of hers. While she has not
 * activated it needs nothing more; once she has, it needs a reason, which is kept with the event. The projects she
 * inherited from that account end with it, and the answer says how many; those the office gave her stay.
 */
export default defineEventHandler(async (event): Promise<UnlinkReport> => {
  event.context.requirePermission('people:link')

  requireJson(event)
  const personId = requireIdParam(event)
  const { email, reason } = parseOrRefuse(UnlinkAccountSchema, await readBody(event))
  const { outcome, endedAssignments } = await unlinkPersonAccount(event, personId, email, reason)

  switch (outcome) {
    case UnlinkOutcome.PERSON_NOT_FOUND:
      throw apiError('NOT_FOUND', 'Esa persona no existe.')
    case UnlinkOutcome.NOT_LINKED:
      throw apiError('NOT_FOUND', 'Esa cuenta no está unida a esa persona.')
    case UnlinkOutcome.REASON_REQUIRED:
      throw apiError('BAD_REQUEST', 'La persona ya activó su acceso: escribe el motivo.')
    case UnlinkOutcome.UNLINKED:
      return { endedAssignments }
  }
})
