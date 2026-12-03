import type { Page } from '~/features/assignments/types'
import type {
  AccessSwitch,
  ActivationKey,
  ImportReport,
  ImportRow,
  NewPerson,
  RegisteredAccess,
  RegisteredPerson,
  UnlinkReport,
} from '~/features/people/types'
import { BaseService } from '~/core/service'

enum PeopleEndpoint {
  PEOPLE = '/api/people',
  IMPORT = '/api/people/import',
  ACCESS_SWITCH = '/api/people/access-switch',
}

/**
 * Access by cédula, as the people who hand it out see it: register a person, restore her access, retire,
 * reinstate and move her, and the office's switch. Same-origin, with the session cookie; every id comes from a
 * list the server sent. The one-time keys come back in the answer of `register` and `resetAccess` and nowhere else.
 */
export class PeopleService extends BaseService {
  // Empty base URL: these routes are served by this app, so requests stay relative.
  constructor() {
    super('', '')
  }

  listPeople(page: number) {
    return this.api<Page<RegisteredPerson>>(PeopleEndpoint.PEOPLE, { query: { page } })
  }

  register(person: NewPerson) {
    return this.api<RegisteredAccess>(PeopleEndpoint.PEOPLE, { method: 'POST', body: person })
  }

  /** The office's list, at most 300 rows a call (the server refuses more). One outcome per row comes back, in order. */
  importPeople(rows: ImportRow[]) {
    return this.api<ImportReport>(PeopleEndpoint.IMPORT, { method: 'POST', body: { rows } })
  }

  resetAccess(personId: string) {
    return this.api<ActivationKey>(this.personPath(personId, 'reset-access'), { method: 'POST', body: {} })
  }

  retire(personId: string) {
    return this.api<null>(this.personPath(personId, 'retire'), { method: 'POST', body: {} })
  }

  reinstate(personId: string) {
    return this.api<null>(this.personPath(personId, 'reinstate'), { method: 'POST', body: {} })
  }

  move(personId: string, projectId: string) {
    return this.api<null>(this.personPath(personId, 'move'), { method: 'POST', body: { projectId } })
  }

  /** Joins the person to the email account she already has (the office): her history is then read from both. */
  linkAccount(personId: string, email: string) {
    return this.api<null>(this.personPath(personId, 'link-account'), { method: 'POST', body: { email } })
  }

  /** Takes an email account away from the person (the office); `reason` is required once she has activated. */
  unlinkAccount(personId: string, email: string, reason?: string) {
    return this.api<UnlinkReport>(this.personPath(personId, 'unlink-account'), {
      method: 'POST',
      body: reason ? { email, reason } : { email },
    })
  }

  loadAccessSwitch() {
    return this.api<AccessSwitch>(PeopleEndpoint.ACCESS_SWITCH)
  }

  saveAccessSwitch(enabled: boolean) {
    return this.api<null>(PeopleEndpoint.ACCESS_SWITCH, { method: 'PUT', body: { enabled } })
  }

  private personPath(personId: string, action: string) {
    return `${PeopleEndpoint.PEOPLE}/${encodeURIComponent(personId)}/${action}`
  }
}
