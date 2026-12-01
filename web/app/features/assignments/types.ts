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

/** A project on the admin's screen: its region and who works there today. */
export interface ManagedProject extends ProjectOption {
  region: Region | null
  assignees: string[]
}
