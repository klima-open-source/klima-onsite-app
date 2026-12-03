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
import { fetchSolarversoReport, listSolarversoProjects } from '~~/server/utils/solarverso'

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
 * The report of every project under construction with someone assigned, one call each in turn: the copy is daily and
 * the list is a few dozen. A report that fails (refused, not found, slow) is logged and skipped, so the obra keeps the
 * one it had; and nothing here may fail the sync, whose copy of the projects already stands.
 */
async function syncReports(event: H3Event, token?: string): Promise<void> {
  try {
    const reports: Array<{ solarversoId: number; report: SolarversoReport }> = []
    for (const solarversoId of await listSolarversoReportTargets(event, token)) {
      try {
        const report = await fetchSolarversoReport(event, solarversoId)
        if (report) reports.push({ solarversoId, report })
      } catch (err) {
        logger.error('cronograma', err)
      }
    }
    if (reports.length > 0) await applySolarversoReports(event, reports, token)
  } catch (err) {
    logger.error('cronograma', err)
  }
}

/**
 * Reads Solarverso and hands the result to the database in one call. If
 * Solarverso does not answer, nothing is written: the copy stays as it was.
 * Right after, a second call tells the database which farms already operate,
 * with the same session; if it fails, the first already stands, the failure is
 * logged and tomorrow's copy tries again. Last, the reports of the works that have people (`syncReports`). With `token`, the database call runs as that session (the robot's); without
 * it, as the signed-in user's.
 */
export async function syncSolarverso(
  event: H3Event,
  token?: string,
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

  await syncReports(event, token)

  return { ...result, farms }
}
