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
  SolarversoSyncItem,
  SolarversoSyncResult,
} from '~/features/schedule/types'
import { logger } from '~/core/logger'
import { isOperating, isSiteWork } from '~/features/schedule/compare'
import { applyOperatingFarms, applySolarversoSync } from '~~/server/utils/reports-repository'
import { listSolarversoProjects } from '~~/server/utils/solarverso'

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
 * Reads Solarverso and hands the result to the database in one call. If
 * Solarverso does not answer, nothing is written: the copy stays as it was.
 * Right after, a second call tells the database which farms already operate,
 * with the same session; if it fails, the first already stands, the failure is
 * logged and tomorrow's copy tries again. With `token`, the database call runs as that session (the robot's); without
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

  return { ...result, farms }
}
