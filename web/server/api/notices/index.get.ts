import type { ResidentNotice, SentNotice } from '~/features/notices/types'
import { z } from 'zod'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { hasPermission } from '~/core/permissions'
import { noticeCutoff } from '~/features/notices/notices'
import { NoticeBox } from '~/features/notices/types'
import { listMyNotices, listSentNotices } from '~~/server/utils/notices-repository'
import { parseOrRefuse, requireUser } from '~~/server/utils/request'

const QuerySchema = z.object({ box: z.enum(NoticeBox, 'Bandeja inválida.').optional() })

/**
 * The notices that concern the caller. `?box=recibidos`: the ones sent to them
 * in the last week that they have not confirmed. `?box=enviados`: the ones they
 * may follow as a sender, with how many read each — only for whoever sends.
 * Someone who sends and also works on a project has both.
 *
 * Without a box — the app before office reports, until it updates — whoever
 * sends gets the sent ones and everyone else the received ones, as before.
 */
export default defineEventHandler(async (event): Promise<SentNotice[] | ResidentNotice[]> => {
  event.context.requirePermission('notices:read')

  const user = requireUser(event)
  const { box } = parseOrRefuse(QuerySchema, getQuery(event))

  if (box === NoticeBox.SENT) {
    event.context.requirePermission('notices:send')
    return listSentNotices(event, user.id)
  }
  if (box === undefined && hasPermission(ROLE_PERMISSIONS, user.role, 'notices:send')) {
    return listSentNotices(event, user.id)
  }

  return listMyNotices(event, user.id, noticeCutoff(new Date()))
})
