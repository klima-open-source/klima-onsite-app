import type { Page } from '~/features/assignments/types'
import type { PendingClaim } from '~/features/people/types'
import { PageQuerySchema } from '~/features/assignments/schemas'
import { listPendingClaims } from '~~/server/utils/people-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * The claims waiting for the caller to decide, a page at a time: a resident's the first of her project's window,
 * the office's all of them (the database decides which, by who is asking). The card has what the approver needs to
 * recognise the person and never the cédula or its digest.
 */
export default defineEventHandler(async (event): Promise<Page<PendingClaim>> => {
  event.context.requirePermission('people:approve')

  const { page } = parseOrRefuse(PageQuerySchema, getQuery(event))

  return listPendingClaims(event, page)
})
