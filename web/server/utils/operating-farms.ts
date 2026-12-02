import type { H3Event } from 'h3'
import { logger } from '~/core/logger'
import { listOperatingFarmCodes, listOperatingFarmIds } from '~~/server/utils/reports-repository'

/**
 * The farms that already operate, to leave out of the lists of works. These
 * lists only ever lose noise if this read fails, never their own answer: on a
 * failure the failure is logged and nothing is left out.
 */
export async function operatingFarmIdsOrNone(event: H3Event): Promise<ReadonlySet<string>> {
  try {
    return await listOperatingFarmIds(event)
  } catch (err) {
    logger.error('operating-farms', err)
    return new Set()
  }
}

/** The same, by code. */
export async function operatingFarmCodesOrNone(event: H3Event): Promise<ReadonlySet<string>> {
  try {
    return await listOperatingFarmCodes(event)
  } catch (err) {
    logger.error('operating-farms', err)
    return new Set()
  }
}
