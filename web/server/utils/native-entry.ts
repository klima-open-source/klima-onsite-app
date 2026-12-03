/**
 * What the two ways in have in common, called with the session of the device account that is going to be hers.
 *
 * The database does the checking and the binding (and counts every failure against the device and the cédula); this is
 * the part that is the server's: refuse what is not a credential's outcome in the table's words, never lose the
 * answer to an outage that is not a wrong credential, and read her role afterwards — the middleware read it before she
 * was bound — so the phone does not have to ask again.
 */
import type { H3Event } from 'h3'
import type { NativeEntryResponse } from '~/features/auth/types'
import type { AccessResult } from '~~/server/utils/access-repository'
import { logger } from '~/core/logger'
import { accountOf } from '~~/server/utils/account-repository'
import { apiError } from '~~/server/utils/api-error'
import type { Door} from '~~/server/utils/access-outcome';
import { refuseUnlessOk } from '~~/server/utils/access-outcome'
import {
  MESSAGE_SERVER_UNREACHABLE,
  nativeClientConfig,
  noStore,
} from '~~/server/utils/native-client'
import { requirePepperCanary } from '~~/server/utils/pepper-canary'
import { requireAccessToken, requireUser } from '~~/server/utils/request'

export async function enterAsDevice(
  event: H3Event,
  door: Door,
  attempt: () => Promise<AccessResult>,
): Promise<NativeEntryResponse> {
  const device = requireUser(event)
  const accessToken = requireAccessToken(event)
  await requirePepperCanary(event)

  let result: AccessResult
  try {
    result = await attempt()
  } catch (err) {
    logger.error('auth', err)
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE)
  }
  refuseUnlessOk(door, result)

  // The middleware asked the database for this account's role before she was bound, and kept the answer for the request.
  event.context.accountRole = undefined
  event.context.accountStatus = undefined
  const { user, account, endReason } = await accountOf(event, device, accessToken)
  noStore(event)
  return { user, client: nativeClientConfig(event, user, account, endReason) }
}
