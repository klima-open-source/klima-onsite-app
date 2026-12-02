import type { TermsStatus } from '~/features/terms/types'
import { logger } from '~/core/logger'
import { TERMS_TEXT, TERMS_VERSION, termsRequiredFor, unfilledPlaceholders } from '~/features/terms/text'
import { unavailableError } from '~~/server/utils/api-error'
import { requireUser } from '~~/server/utils/request'
import {
  loadTermsStatus,
  TERMS_NOT_PUBLISHED,
  termsSha256,
} from '~~/server/utils/terms-repository'

/**
 * The terms and what the caller decided on them. Everyone of the app may read
 * them; whether she must decide is `required`. Nothing is offered while the text
 * still has values legal must fill, or while this text is not exactly the one the
 * database has published (version and hash): a text that a decision would be
 * refused on is never shown.
 */
export default defineEventHandler(async (event): Promise<TermsStatus> => {
  event.context.requirePermission('terms:accept')

  if (unfilledPlaceholders(TERMS_TEXT).length > 0) throw unavailableError(TERMS_NOT_PUBLISHED)

  const user = requireUser(event)
  const { current, currentSha256, decision } = await loadTermsStatus(event)
  if (current !== TERMS_VERSION) throw unavailableError(TERMS_NOT_PUBLISHED)
  if (currentSha256 !== termsSha256(TERMS_TEXT)) {
    // The version is the published one but the words are not: a deploy and a migration disagree.
    logger.error('terms', new Error('TERMS_TEXT differs from the published hash'))
    throw unavailableError(TERMS_NOT_PUBLISHED)
  }

  return {
    version: TERMS_VERSION,
    required: termsRequiredFor(user.role),
    text: TERMS_TEXT,
    decision,
  }
})
