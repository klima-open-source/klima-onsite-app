import type { Page } from '~/features/assignments/types'
import type {
  ClaimableRole,
  ClaimLimits,
  ClaimSettings,
  ClaimSwitches,
  JoinCodeStatus,
  PendingClaimsPage,
  PersonOfProject,
  RejectReason,
  RotatedJoinCode,
} from '~/features/people/types'
import { BaseService } from '~/core/service'

enum PeopleEndpoint {
  PEOPLE = '/api/people',
  CLAIMS = '/api/people/claims',
  JOIN_CODE = '/api/people/join-code',
  SETTINGS = '/api/people/settings',
  LIMITS = '/api/people/limits',
}

/**
 * The approvers' half of «acceso por cédula»: the claims waiting, the people of the project, the project's code
 * and the claims' settings. Same-origin, with the session cookie; the ids always come from a list the server sent.
 */
export class PeopleService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  listClaims(page: number) {
    return this.api<PendingClaimsPage>(PeopleEndpoint.CLAIMS, { query: { page } })
  }

  /** The role is the one the approver gives: the database decides whether she may. */
  approve(claimId: string, role: ClaimableRole) {
    return this.api<null>(`${PeopleEndpoint.CLAIMS}/${encodeURIComponent(claimId)}/approve`, {
      method: 'POST',
      body: { role },
    })
  }

  reject(claimId: string, reason: RejectReason) {
    return this.api<null>(`${PeopleEndpoint.CLAIMS}/${encodeURIComponent(claimId)}/reject`, {
      method: 'POST',
      body: { reason },
    })
  }

  listPeople(page: number) {
    return this.api<Page<PersonOfProject>>(PeopleEndpoint.PEOPLE, { query: { page } })
  }

  retire(personId: string) {
    return this.api<null>(`${PeopleEndpoint.PEOPLE}/${encodeURIComponent(personId)}/retire`, {
      method: 'POST',
    })
  }

  reinstate(personId: string) {
    return this.api<null>(`${PeopleEndpoint.PEOPLE}/${encodeURIComponent(personId)}/reinstate`, {
      method: 'POST',
    })
  }

  joinCodeStatus() {
    return this.api<JoinCodeStatus>(PeopleEndpoint.JOIN_CODE)
  }

  /**
   * Puts a new code on a project: the caller's own without an id (a resident's only choice), or the one the
   * office names. The answer is the only time the code is seen.
   */
  rotateJoinCode(projectId?: string) {
    return this.api<RotatedJoinCode>(PeopleEndpoint.JOIN_CODE, {
      method: 'POST',
      body: projectId ? { projectId } : {},
    })
  }

  loadSettings() {
    return this.api<ClaimSettings>(PeopleEndpoint.SETTINGS)
  }

  saveSwitches(switches: ClaimSwitches) {
    return this.api<null>(PeopleEndpoint.SETTINGS, { method: 'PUT', body: switches })
  }

  saveLimits(limits: ClaimLimits) {
    return this.api<null>(PeopleEndpoint.LIMITS, { method: 'PUT', body: limits })
  }
}
