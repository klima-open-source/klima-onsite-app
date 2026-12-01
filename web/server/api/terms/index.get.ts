import type { TermsStatus } from '~/features/terms/types'
import { TERMS_TEXT, TERMS_VERSION, termsRequiredFor, unfilledPlaceholders } from '~/features/terms/text'
import { loadTermsStatus, termsUnavailable } from '~~/server/utils/terms-repository'
import { requireUser } from '~~/server/utils/request'

/**
 * The terms and what the caller decided on them. Everyone of the app may read
 * them; whether she must decide is `required`. Nothing is offered while the text
 * still has values legal must fill, or while this version is not the one the
 * database has published.
 */
export default defineEventHandler(async (event): Promise<TermsStatus> => {
  event.context.requirePermission('terms:accept')

  const user = requireUser(event)
  const { current, decision } = await loadTermsStatus(event)
  if (current !== TERMS_VERSION || unfilledPlaceholders(TERMS_TEXT).length > 0) {
    throw termsUnavailable()
  }

  return {
    version: TERMS_VERSION,
    required: termsRequiredFor(user.role),
    text: TERMS_TEXT,
    decision,
  }
})
