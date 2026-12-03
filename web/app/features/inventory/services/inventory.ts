import type { Page } from '~/features/assignments/types'
import type { SyncedMovement } from '~/features/inventory/types'
import { BaseService } from '~/core/service'
import { INVENTORY_PAGE_SIZE, InventoryEndpoint, reopenPushPath } from '~/features/inventory/rules'

/** Reads the spoken inventory for the office. Same-origin, with the session cookie. */
export class InventoryService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  /** One page of the confirmed movements with their hand-off state; `unsent` keeps what has not reached the platform. */
  listSync(unsent: boolean, offset: number) {
    return this.api<Page<SyncedMovement>>(InventoryEndpoint.SYNC, {
      query: { limit: INVENTORY_PAGE_SIZE, offset, unsent: String(unsent) },
    })
  }

  /** «Reintentar»: an admin reopens a hand-off that failed for good; it goes back to pending. */
  reopen(movementId: string) {
    return this.api<unknown>(reopenPushPath(movementId), { method: 'POST' })
  }
}
