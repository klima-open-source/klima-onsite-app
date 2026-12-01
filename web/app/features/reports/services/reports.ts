import type { ComplianceTable } from '~/features/ranking/types'
import type { ScheduleOverview } from '~/features/schedule/types'
import type { BoardRow, DayText, Project } from '~/features/reports/types'
import { BaseService } from '~/core/service'
import { ReportsEndpoint } from '~/features/reports/endpoints'

/**
 * The browser's reads of report data. It talks to this app's own routes, with
 * the session cookie; the database, Discord and Solarverso are reached from the
 * server. Sending reports is the outbox's job (`services/outbox-gateway.ts`),
 * which also runs inside the service worker.
 */
export class ReportsService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  listProjects() {
    return this.api<Project[]>(ReportsEndpoint.PROJECTS)
  }

  loadBoard(date: string) {
    return this.api<BoardRow[]>(ReportsEndpoint.BOARD, { query: { date } })
  }

  loadBoardDay(projectId: string, date: string) {
    return this.api<DayText>(ReportsEndpoint.BOARD_DAY, { query: { projectId, date } })
  }

  loadSchedule(date: string) {
    return this.api<ScheduleOverview>(ReportsEndpoint.SCHEDULE, { query: { date } })
  }

  loadCompliance(date: string) {
    return this.api<ComplianceTable>(ReportsEndpoint.COMPLIANCE, { query: { date } })
  }
}
