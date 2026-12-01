import type { UserRole } from '~/types/user'

/**
 * The three regions the projects are followed by. Fixed: a project's region is
 * set by an admin, project by project, and one without a region is read only
 * by whoever reads every project.
 */
export enum Region {
  CESAR_GUAJIRA = 'cesar_guajira',
  SANTANDER = 'santander',
  SABANA_COSTA = 'sabana_costa',
}

/** What the home screen shows a person, by what they may do and whether they have a project. */
export enum HomeView {
  REPORT = 'report',
  CHOOSE_PROJECT = 'choose_project',
  BOARD = 'board',
  NOTHING = 'nothing',
}

/** A project as a list offers it: enough to tell it from the others. */
export interface ProjectOption {
  id: string
  code: string
  name: string
}

/**
 * A project with its terrain: the projects that share its piece of land, which
 * whoever is assigned to it covers and reports to.
 */
export interface SiteProjectOption extends ProjectOption {
  /** The code of every project of its terrain, its own included, in order. */
  siteCodes: string[]
}

/** One page of a list, and whether there is more after it. */
export interface Page<T> {
  items: T[]
  hasMore: boolean
}

/** Someone an admin can give a project to, with the one they have. */
export interface AssignablePerson {
  id: string
  name: string
  role: UserRole
  /** Null: no project yet. */
  project: ProjectOption | null
  assignedAt: string | null
  /** Null when nobody did: the assignment was carried over from before. */
  assignedByName: string | null
  /** The regions a regional leader follows; empty for everyone else. */
  regions: Region[]
}

/** A project on the admin's screen: its terrain, its region, who works there today and whether it is in works. */
export interface ManagedProject extends SiteProjectOption {
  /** Those of `siteCodes` with a Discord thread: where a report of the terrain is posted. */
  siteThreadCodes: string[]
  region: Region | null
  assignees: string[]
  /** Offered for choosing, and its people reminded: Solarverso says so, or an admin keeps it. */
  underConstruction: boolean
  /** Solarverso says it already operates: a farm, which O&M visits and residents never report on. */
  inOperation: boolean
  /** An admin keeps it in works whatever Solarverso says («Sigue en obra»). */
  keepsSiteWork: boolean
}
