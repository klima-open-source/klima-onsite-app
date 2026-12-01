import type { UsageRecord } from '~/features/usage/events'
import type { DayRange, UsageReceipt, UsageReport } from '~/features/usage/types'
import { BaseService } from '~/core/service'

enum UsageEndpoint {
  EVENTS = '/api/usage',
  SUMMARY = '/api/usage/summary',
}

/** Sends how the app was used, and reads it back for the office. Same-origin, with the session cookie. */
export class UsageService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  send(events: readonly UsageRecord[]) {
    return this.api<UsageReceipt>(UsageEndpoint.EVENTS, { method: 'POST', body: { events } })
  }

  /**
   * The same, for when the page is going away: the browser delivers it after
   * the page is gone. Same origin, so it carries the session cookie. Answers
   * whether the browser took it, not whether it arrived.
   */
  sendOnLeave(events: readonly UsageRecord[]): boolean {
    const body = new Blob([JSON.stringify({ events })], { type: 'application/json' })
    return navigator.sendBeacon(UsageEndpoint.EVENTS, body)
  }

  loadReport(range: DayRange) {
    return this.api<UsageReport>(UsageEndpoint.SUMMARY, { query: { ...range } })
  }
}
