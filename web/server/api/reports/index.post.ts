import { correctedCapturedAt } from '~/features/reports/moments'
import { ReportSubmissionRequestSchema } from '~/features/reports/schemas'
import { saveReport } from '~~/server/utils/reports-repository'
import { parseOrRefuse } from '~~/server/utils/request'

/**
 * Saves a report. The phone may send the same one more than once — it retries
 * whenever an answer does not arrive — and every repeat is a no-op.
 *
 * The phone says what time it believes it is as it sends; if its clock is off,
 * the capture time is moved by the error and what the phone said is kept. The
 * report is never refused for it.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const { clientNow, ...submission } = parseOrRefuse(
    ReportSubmissionRequestSchema,
    await readBody(event),
  )

  const capturedAt = correctedCapturedAt(submission.capturedAt, clientNow ?? null, new Date())
  const clientCapturedAt = capturedAt === submission.capturedAt ? null : submission.capturedAt

  await saveReport(event, { ...submission, capturedAt }, clientCapturedAt)

  setResponseStatus(event, 204)
  return null
})
