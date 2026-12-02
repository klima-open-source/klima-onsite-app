import { ownBlockers, reportTypeOf } from '~/features/reports/checklist'
import { logger } from '~/core/logger'
import { correctedCapturedAt } from '~/features/reports/moments'
import { ReportSubmissionRequestSchema } from '~/features/reports/schemas'
import { findOpenBlockerReasons, saveReport } from '~~/server/utils/reports-repository'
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
 * opens and closes only its own blockers. What it lists of another's is left
 * out, and said in the log, and the rest of the report is saved: a field
 * report is worth more than a stale reference to a blocker, and one refused
 * here could never be sent. The database refuses it too
 * (`blockers_report_type_rule`), for a call that does not come through here.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const type = reportTypeOf(requireUser(event).role)
  const { clientNow, ...submission } = parseOrRefuse(
    ReportSubmissionRequestSchema,
    await readBody(event),
  )

  const open =
    submission.closedBlockerIds.length > 0
      ? await findOpenBlockerReasons(event, submission.projectId, submission.closedBlockerIds)
      : []
  const { newBlockers, closedBlockerIds, leftOutNew, leftOutClosed } = ownBlockers(
    type,
    submission,
    open,
  )
  if (leftOutNew > 0 || leftOutClosed.length > 0) {
    // Ids and counts only: what a blocker says is the person's.
    logger.error(
      'reports',
      new Error(
        `Report ${submission.id} (${type}): left out ${leftOutNew} blocker(s) to open and ` +
          `${leftOutClosed.length} to close that a report of its type may not touch (${leftOutClosed.join(', ')}).`,
      ),
    )
  }

  const capturedAt = correctedCapturedAt(submission.capturedAt, clientNow ?? null, new Date())
  const clientCapturedAt = capturedAt === submission.capturedAt ? null : submission.capturedAt

  await saveReport(
    event,
    { ...submission, newBlockers, closedBlockerIds, capturedAt },
    clientCapturedAt,
  )

  setResponseStatus(event, 204)
  return null
})
