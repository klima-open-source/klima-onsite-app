/**
 * Copies Solarverso into the database: the one place that reads it. A daily job
 * (`/cron/solarverso`, as the robot) and an admin's button
 * (`POST /api/projects/sync`, as the admin) both come here; every other endpoint
 * reads the copy and never waits for Solarverso.
 */
import type { H3Event } from 'h3'
import type {
  OperatingFarmItem,
  SolarversoProject,
  SolarversoReport,
  SolarversoReportTarget,
  SolarversoSyncItem,
  SolarversoSyncResult,
} from '~/features/schedule/types'
import { logger } from '~/core/logger'
import { isOperating, isSiteWork } from '~/features/schedule/compare'
import {
  applyOperatingFarms,
  applySolarversoReports,
  applySolarversoSync,
  listSolarversoReportTargets,
} from '~~/server/utils/reports-repository'
import { fetchSolarversoReport, isSolarversoRefusal, listSolarversoProjects } from '~~/server/utils/solarverso'

const BAD_GATEWAY = 502

function toSyncItem(project: SolarversoProject): SolarversoSyncItem {
  return {
    solarversoId: project.id,
    code: project.code,
    name: project.name,
    discordThreadId: project.discordThreadId,
    site: project.site,
    underConstruction: isSiteWork(project),
    snapshot: project,
  }
}

function toOperatingFarm(project: SolarversoProject): OperatingFarmItem {
  return {
    solarversoId: project.id,
    code: project.code,
    name: project.name,
    discordThreadId: project.discordThreadId,
    site: project.site,
    inOperation: isOperating(project),
    snapshot: project,
  }
}

/**
 * The reports part of the daily job has its own clock. The cron route may run 300 s (`maxDuration`); the project
 * sync before it (a few pages of the list at up to 20 s each) and ending the robot's session after it need well under
 * a minute, so the reports get 120 s: past that no new call is made, and one already started ends within its own 8 s
 * (`REPORT_TIMEOUT_MS`). That leaves about 170 s of margin under the limit.
 */
const REPORTS_BUDGET_MS = 120_000
/** Calls in flight at once: Solarverso is slow, not fragile, and the account is one. */
const REPORTS_CONCURRENCY = 3
/** Reports are handed to the database this many at a time, so a late stop loses nothing already read. */
const REPORTS_BATCH = 5
/** An obra whose report had at least this many activities and now has none is a report gone wrong, not a finished work. */
const SHRINK_GUARD_ACTIVITIES = 5

/** Whether a report may replace the one the obra has: not one that shrank to nothing. */
function replacesPrevious(report: SolarversoReport, target: SolarversoReportTarget): boolean {
  return !(target.previousActivities >= SHRINK_GUARD_ACTIVITIES && report.activities.length === 0)
}

/**
 * The report of every project under construction with someone assigned, the one with the oldest report first, three at
 * a time within a total time budget, handed to the database in batches as they come. What does not come — a report
 * that fails, is refused, is empty or shrank to nothing — is logged (`cronograma`) and not sent, so the obra keeps the
 * one it had with its date. The account being refused (401/403) stops the calls at once, with one line in the log.
 * Nothing here may fail the sync, whose copy of the projects already stands.
 */
async function syncReports(event: H3Event, token?: string): Promise<void> {
  const pending: Array<{ solarversoId: number; report: SolarversoReport }> = []
  const flush = async () => {
    const batch = pending.splice(0)
    if (batch.length === 0) return
    try {
      await applySolarversoReports(event, batch, token)
    } catch (err) {
      logger.error('cronograma', err)
    }
  }

  let refused = false
  const deadline = Date.now() + REPORTS_BUDGET_MS
  let queue: SolarversoReportTarget[] = []
  try {
    queue = await listSolarversoReportTargets(event, token)

    const readOne = async (target: SolarversoReportTarget) => {
      try {
        const report = await fetchSolarversoReport(event, target.solarversoId)
        if (report === null) {
          logger.error('cronograma', new Error(`Solarverso sent no usable report for ${target.solarversoId}.`))
        } else if (!replacesPrevious(report, target)) {
          logger.error(
            'cronograma',
            new Error(`The report of ${target.solarversoId} came without activities and had ${target.previousActivities}: kept the previous.`),
          )
        } else {
          pending.push({ solarversoId: target.solarversoId, report })
          if (pending.length >= REPORTS_BATCH) await flush()
        }
      } catch (err) {
        // Only the first refusal is a line of its own: the rest would say the same.
        if (!isSolarversoRefusal(err)) logger.error('cronograma', err)
        else if (!refused) {
          refused = true
          logger.error('cronograma', err)
        }
      }
    }
    const next = () => (refused || Date.now() >= deadline ? undefined : queue.shift())
    const worker = async () => {
      for (let target = next(); target; target = next()) await readOne(target)
    }

    // The first call goes alone: an account that is refused is found out with one attempt, not three.
    const first = next()
    if (first) await readOne(first)
    await Promise.all(Array.from({ length: REPORTS_CONCURRENCY }, worker))
    if (!refused && queue.length > 0) {
      logger.error('cronograma', new Error(`Out of time for the reports: ${queue.length} obras wait for tomorrow.`))
    }
  } catch (err) {
    logger.error('cronograma', err)
  } finally {
    await flush()
  }
}

/**
 * Reads Solarverso and hands the result to the database in one call. If
 * Solarverso does not answer, nothing is written: the copy stays as it was.
 * Right after, a second call tells the database which farms already operate,
 * with the same session; if it fails, the first already stands, the failure is
 * logged and tomorrow's copy tries again. With `withReports` (the scheduled job only), last, the reports of the works that have people (`syncReports`). With `token`, the database call runs as that session (the robot's); without
 * it, as the signed-in user's.
 */
export async function syncSolarverso(
  event: H3Event,
  token?: string,
  /** Only the scheduled job reads the reports: a person waiting on a button gets the project sync alone. */
  withReports = false,
): Promise<SolarversoSyncResult> {
  let projects: Map<number, SolarversoProject>
  try {
    projects = await listSolarversoProjects(event)
  } catch (err) {
    logger.error('solarverso', err)
    throw createError({
      statusCode: BAD_GATEWAY,
      statusMessage: 'SERVER_ERROR',
      data: { status: 'SERVER_ERROR', message: 'Solarverso no respondió. Intenta más tarde.' },
    })
  }

  const all = [...projects.values()]
  const result = await applySolarversoSync(event, all.map(toSyncItem), token)

  let farms: SolarversoSyncResult['farms'] = null
  try {
    farms = await applyOperatingFarms(event, all.map(toOperatingFarm), token)
  } catch (err) {
    logger.error('solarverso', err)
  }

  if (withReports) await syncReports(event, token)

  return { ...result, farms }
}
