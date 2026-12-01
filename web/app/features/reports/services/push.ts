import type { PushTarget } from '~/features/reports/schemas'
import { BaseService } from '~/core/service'
import { ReportsEndpoint } from '~/features/reports/endpoints'

const REMOVE_TIMEOUT_MS = 5_000

/** Turns reminders on and off for this phone. Same-origin, with the session cookie. */
export class PushService extends BaseService {
  constructor() {
    super('', '')
  }

  save(subscription: PushTarget) {
    return this.api<null>(ReportsEndpoint.PUSH_SUBSCRIPTIONS, {
      method: 'POST',
      body: subscription,
    })
  }

  /**
   * In the body: an endpoint is as good as an address, and URLs end up in logs.
   * Short timeout: it runs on the way to signing out, which must not hang on
   * weak signal — the robot forgets the subscription later anyway.
   */
  remove(endpoint: string) {
    return this.api<null>(ReportsEndpoint.PUSH_SUBSCRIPTIONS, {
      method: 'DELETE',
      body: { endpoint },
      timeout: REMOVE_TIMEOUT_MS,
    })
  }
}
