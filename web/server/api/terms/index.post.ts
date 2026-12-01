import { TermsDecisionSchema } from '~/features/terms/schemas'
import { TERMS_TEXT, TERMS_VERSION, unfilledPlaceholders } from '~/features/terms/text'
import { apiError, unavailableError } from '~~/server/utils/api-error'
import { parseOrRefuse } from '~~/server/utils/request'
import { recordTermsDecision } from '~~/server/utils/terms-repository'

/**
 * Records the caller's decision, acceptance or refusal, on the current version.
 * Nobody decides for someone else (the database reads the person from the
 * session) and nobody on a text that is not this server's.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('terms:accept')

  const decision = parseOrRefuse(TermsDecisionSchema, await readBody(event))
  if (decision.version !== TERMS_VERSION) {
    throw apiError('BAD_REQUEST', 'Esa versión de los términos ya no está vigente.')
  }
  if (unfilledPlaceholders(TERMS_TEXT).length > 0) throw unavailableError('Los términos aún no están publicados.')

  await recordTermsDecision(event, decision)

  setResponseStatus(event, 204)
  return null
})
