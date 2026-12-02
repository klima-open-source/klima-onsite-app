import { reasonsClosedBy, reasonsOpenedBy, reportTypeOf } from '~/features/reports/checklist'
import { correctedCapturedAt } from '~/features/reports/moments'
import { ReportSubmissionRequestSchema } from '~/features/reports/schemas'
import { apiError } from '~~/server/utils/api-error'
import { findBlockerCategories, saveReport } from '~~/server/utils/reports-repository'
import { parseOrRefuse, requireUser } from '~~/server/utils/request'

/**
 * Saves a report. The phone may send the same one more than once — it retries
 * whenever an answer does not arrive — and every repeat is a no-op.
 *
 * The phone says what time it believes it is as it sends; if its clock is off,
 * the capture time is moved by the error and what the phone said is kept. The
 * report is never refused for it.
 *
 * Each type of report (the sender's role decides it, as the database does)
 * opens and closes only its own blockers: one that would open or close another
 * is refused here with a typed answer, before anything is saved. The database
 * refuses it too (`blockers_report_type_rule`).
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const type = reportTypeOf(requireUser(event).role)
  const { clientNow, ...submission } = parseOrRefuse(
    ReportSubmissionRequestSchema,
    await readBody(event),
  )

  if (submission.newBlockers.some((blocker) => !reasonsOpenedBy(type).includes(blocker.category))) {
    throw apiError('BAD_REQUEST', 'Tu reporte no abre bloqueos de ese tipo.')
  }
  if (submission.closedBlockerIds.length > 0) {
    const closing = await findBlockerCategories(
      event,
      submission.projectId,
      submission.closedBlockerIds,
    )
    if (closing.some((category) => !reasonsClosedBy(type).includes(category))) {
      throw apiError('FORBIDDEN', 'Tu reporte no cierra ese bloqueo.')
    }
  }

  const capturedAt = correctedCapturedAt(submission.capturedAt, clientNow ?? null, new Date())
  const clientCapturedAt = capturedAt === submission.capturedAt ? null : submission.capturedAt

  await saveReport(event, { ...submission, capturedAt }, clientCapturedAt)

  setResponseStatus(event, 204)
  return null
})
