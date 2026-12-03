import type { Page } from '~/features/assignments/types'
import type { MyBlocker } from '~/features/reports/types'
import { PageQuerySchema } from '~/features/assignments/schemas'
import { listMyAccountIds, listMyBlockers } from '~~/server/utils/reports-repository'
import { parseOrRefuse, requireUser } from '~~/server/utils/request'

/**
 * «Lo que pediste»: the blockers the caller opened with her reports, across
 * her projects, open or closed and by whom, the newest first, a page at a
 * time. Whose they are comes from the session alone; nothing in the request
 * names a person.
 */
export default defineEventHandler(async (event): Promise<Page<MyBlocker>> => {
  event.context.requirePermission('reports:create')

  requireUser(event)
  const { page } = parseOrRefuse(PageQuerySchema, getQuery(event))

  return listMyBlockers(event, await listMyAccountIds(event), page)
})
