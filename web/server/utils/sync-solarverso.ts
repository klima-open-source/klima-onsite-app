/**
 * Copies Solarverso into the database: the one place that reads it. A daily job
 * (`/cron/solarverso`, as the robot) and an admin's button
 * (`POST /api/projects/sync`, as the admin) both come here; every other endpoint
 * reads the copy and never waits for Solarverso.
 */
import type { H3Event } from 'h3'
import type { SolarversoProject, SolarversoSyncItem } from '~/features/schedule/types'
import { logger } from '~/core/logger'
import { isSiteWork } from '~/features/schedule/compare'
import { applySolarversoSync } from '~~/server/utils/reports-repository'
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

/**
 * Reads Solarverso and hands the result to the database in one call. If
 * Solarverso does not answer, nothing is written: the copy stays as it was.
 * With `token`, the database call runs as that session (the robot's); without
 * it, as the signed-in user's.
 */
export async function syncSolarverso(
  event: H3Event,
  token?: string,
): Promise<{ updated: number; added: number }> {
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

  return applySolarversoSync(event, [...projects.values()].map(toSyncItem), token)
}
