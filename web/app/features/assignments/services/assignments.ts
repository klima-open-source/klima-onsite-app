import type {
  AssignablePerson,
  ManagedProject,
  Page,
  Region,
  SiteProjectOption,
} from '~/features/assignments/types'
import { BaseService } from '~/core/service'

enum AssignmentsEndpoint {
  MY_PROJECT = '/api/my-project',
  MY_PROJECT_OPTIONS = '/api/my-project/options',
  PEOPLE = '/api/assignments/people',
  PROJECTS = '/api/assignments/projects',
  LEADERS = '/api/assignments/leaders',
  SITES = '/api/assignments/sites',
}

/** Who works where: a resident's own choice, and the admin's screen. Same-origin, with the session cookie. */
export class AssignmentsService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  /** «¿Cuál es tu obra?»: what the signed-in resident may pick from, one per terrain. */
  listMyOptions() {
    return this.api<SiteProjectOption[]>(AssignmentsEndpoint.MY_PROJECT_OPTIONS)
  }

  /** «ESTA ES MI OBRA». */
  chooseMine(projectId: string) {
    return this.api<null>(AssignmentsEndpoint.MY_PROJECT, { method: 'PUT', body: { projectId } })
  }

  listPeople(page: number) {
    return this.api<Page<AssignablePerson>>(AssignmentsEndpoint.PEOPLE, { query: { page } })
  }

  /** Null leaves the person without a project. */
  assign(userId: string, projectId: string | null) {
    return this.api<null>(`${AssignmentsEndpoint.PEOPLE}/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: { projectId },
    })
  }

  listProjects(page: number) {
    return this.api<Page<ManagedProject>>(AssignmentsEndpoint.PROJECTS, { query: { page } })
  }

  setRegion(projectId: string, region: Region | null) {
    return this.api<null>(`${AssignmentsEndpoint.PROJECTS}/${encodeURIComponent(projectId)}`, {
      method: 'PUT',
      body: { region },
    })
  }

  /** «Sigue en obra»: keeps the project in works whatever Solarverso says, or lets it go. */
  setKeepsSiteWork(projectId: string, keepsSiteWork: boolean) {
    return this.api<null>(
      `${AssignmentsEndpoint.PROJECTS}/${encodeURIComponent(projectId)}/site-work`,
      { method: 'PUT', body: { keepsSiteWork } },
    )
  }

  /** Puts these projects on one terrain of their own; one alone is separated from its terrain. */
  setSite(projectIds: string[]) {
    return this.api<null>(AssignmentsEndpoint.SITES, { method: 'POST', body: { projectIds } })
  }

  setLeaderRegions(userId: string, regions: Region[]) {
    return this.api<null>(`${AssignmentsEndpoint.LEADERS}/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: { regions },
    })
  }
}
