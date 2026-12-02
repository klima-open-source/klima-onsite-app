import type { NativePublicConfig } from '~/features/auth/types'
import { loadClaimAvailability } from '~~/server/utils/people-repository'

/** How long a phone, or the network between, may keep the answer: it changes when the office opens or closes the claims. */
const CONFIG_MAX_AGE_SECONDS = 30

/**
 * What a phone needs before it makes an anonymous account: whether claims are open and whether the consent text is
 * published. For anyone — the account does not exist yet — and only these two values, no counts, so there is nothing
 * to learn from it. Under `/api/auth`, which is open; cacheable for a short while.
 */
export default defineEventHandler(async (event): Promise<NativePublicConfig> => {
  const config = await loadClaimAvailability(event)

  setResponseHeader(
    event,
    'cache-control',
    `public, max-age=${CONFIG_MAX_AGE_SECONDS}, s-maxage=${CONFIG_MAX_AGE_SECONDS}`,
  )
  return config
})
