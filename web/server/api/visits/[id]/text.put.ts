import { correctedCapturedAt } from '~/features/reports/moments'
import { VisitTextRequestSchema } from '~/features/visits/schemas'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'
import { saveVisitText } from '~~/server/utils/visits-repository'

/**
 * Saves what the technician typed into the report of the visit. Each save is a text of its own
 * (the phone mints its id): the last one counts, an empty one clears it, and the same one sent
 * again saves nothing. The time is corrected with the phone's clock error and what the phone
 * said is kept beside it. The text is never logged.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)
  const request = parseOrRefuse(VisitTextRequestSchema, await readBody(event))

  const writtenAt =
    request.writtenAt === undefined ? null : correctedCapturedAt(request.writtenAt, request.clientNow ?? null, new Date())

  await saveVisitText(event, visitId, {
    id: request.id,
    body: request.text.trim(),
    writtenAt,
    clientWrittenAt: writtenAt === request.writtenAt ? null : (request.writtenAt ?? null),
  })

  setResponseStatus(event, 204)
  return null
})
