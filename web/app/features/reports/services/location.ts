import type { LocationPing } from '~/features/reports/schemas'
import { BaseService } from '~/core/service'
import { ReportsEndpoint } from '~/features/reports/endpoints'

/** Sends the positions recorded when the app opened. Same-origin, with the session cookie. */
export class LocationService extends BaseService {
  constructor() {
    super('', '')
  }

  sendPings(pings: LocationPing[]) {
    return this.api<{ saved: number }>(ReportsEndpoint.LOCATION_PINGS, {
      method: 'POST',
      body: { pings },
    })
  }
}
