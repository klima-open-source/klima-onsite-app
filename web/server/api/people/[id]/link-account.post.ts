import { LinkAccountSchema } from '~/features/people/schemas'
import { LinkOutcome } from '~/features/people/types'
import { apiError } from '~~/server/utils/api-error'
import { linkPersonAccount } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireIdParam, requireJson } from '~~/server/utils/request'

const MESSAGES = {
  [LinkOutcome.PERSON_NOT_FOUND]: 'Esa persona no existe.',
  [LinkOutcome.UNKNOWN_ACCOUNT]: 'No hay una cuenta con ese correo.',
  [LinkOutcome.ACCOUNT_TAKEN]: 'Esa cuenta ya está unida a otra persona.',
  [LinkOutcome.NOT_ALLOWED]:
    'Esa cuenta no se puede unir: debe tener el correo confirmado y el mismo cargo que la persona.',
} as const satisfies Record<Exclude<LinkOutcome, LinkOutcome.LINKED>, string>

/**
 * Joins a person to the email account she already has (the office only): her reports, her month and her blockers are
 * then read from both her phones and that account. The account keeps working as it did. An email nobody has, an
 * account that is already another person's and a person that is not there each answer in their own words.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('people:link')

  requireJson(event)
  const personId = requireIdParam(event)
  const { email } = parseOrRefuse(LinkAccountSchema, await readBody(event))
  const outcome = await linkPersonAccount(event, personId, email)

  if (outcome === LinkOutcome.PERSON_NOT_FOUND || outcome === LinkOutcome.UNKNOWN_ACCOUNT) {
    throw apiError('NOT_FOUND', MESSAGES[outcome])
  }
  if (outcome === LinkOutcome.ACCOUNT_TAKEN || outcome === LinkOutcome.NOT_ALLOWED) {
    throw apiError('CONFLICT', MESSAGES[outcome])
  }

  setResponseStatus(event, 204)
  return null
})
