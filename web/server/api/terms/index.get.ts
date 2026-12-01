import type { TermsStatus } from '~/features/terms/types'
import { TERMS_TEXT, TERMS_VERSION, termsRequiredFor, unfilledPlaceholders } from '~/features/terms/text'
import { unavailableError } from '~~/server/utils/api-error'
import { requireUser } from '~~/server/utils/request'
import { loadTermsStatus, termsSha256 } from '~~/server/utils/terms-repository'

const NOT_PUBLISHED = 'Los términos aún no están publicados.'

/**
 * The terms and what the caller decided on them. Everyone of the app may read
 * them; whether she must decide is `required`. Nothing is offered while the text
 * still has values legal must fill, or while this text is not exactly the one the
 * database has published (version and hash): a text that a decision would be
 * refused on is never shown.
 */
export default defineEventHandler(async (event): Promise<TermsStatus> => {
  event.context.requirePermission('terms:accept')

  if (unfilledPlaceholders(TERMS_TEXT).length > 0) throw unavailableError(NOT_PUBLISHED)

  const user = requireUser(event)
  const { current, currentSha256, decision } = await loadTermsStatus(event)
  if (current !== TERMS_VERSION || currentSha256 !== termsSha256(TERMS_TEXT)) {
    throw unavailableError(NOT_PUBLISHED)
  }

  return {
    version: TERMS_VERSION,
    required: termsRequiredFor(user.role),
    text: TERMS_TEXT,
    decision,
  }
})
