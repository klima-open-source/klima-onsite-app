/** This app's own report routes. Shared by the page and the service worker. */
export enum ReportsEndpoint {
  PROJECTS = '/api/projects',
  REPORTS = '/api/reports',
  BOARD = '/api/board',
  BOARD_DAY = '/api/board/day',
  COMPLIANCE = '/api/compliance',
  SCHEDULE = '/api/schedule',
  LOCATION_PINGS = '/api/location-pings',
  PUSH_SUBSCRIPTIONS = '/api/push-subscriptions',
  /** «Lo que pediste»: the blockers the caller opened, and what became of them. */
  MY_BLOCKERS = '/api/blockers/mine',
  /** «Reportes a tiempo»: the caller's own count of the month. */
  MY_ON_TIME = '/api/reports/on-time/mine',
}

export function reportMediaPath(reportId: string): string {
  return `${ReportsEndpoint.REPORTS}/${reportId}/media`
}

export function reportPublishPath(reportId: string): string {
  return `${ReportsEndpoint.REPORTS}/${reportId}/publish`
}

export function reportReviewPath(reportId: string): string {
  return `${ReportsEndpoint.REPORTS}/${reportId}/review`
}

/** `GET`: how the obra stands against its schedule. */
export function projectSchedulePath(projectId: string): string {
  return `${ReportsEndpoint.PROJECTS}/${projectId}/schedule`
}
