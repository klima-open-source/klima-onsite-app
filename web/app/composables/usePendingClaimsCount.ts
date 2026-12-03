import { logger } from '~/core/logger'
import { PeopleService } from '~/features/people/services/people'

/**
 * How many pending claims the caller may see, for the nav entry and the tab. Per request (`useState`), never a
 * module `ref`. It is read when a menu or the page opens and set again by the page after each decision; nothing
 * polls. Null until it is known: the entry then shows no number rather than a zero.
 */
export function usePendingClaimsCount(service?: PeopleService) {
  const total = useState<number | null>('pending-claims-total', () => null)

  /** Asks the server for the first page and keeps only its total; a failure leaves the number as it was. */
  async function refresh() {
    try {
      total.value = (await (service ?? new PeopleService()).listClaims(1)).total
    } catch (err) {
      // The menu is no place for this error: the page shows it when it loads its own list.
      logger.error('people', err)
    }
  }

  return { total, refresh }
}
