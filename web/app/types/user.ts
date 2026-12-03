export enum UserRole {
  /** The projects engineer: assigns projects and regions, sees everything. */
  ADMIN = 'admin',
  /** Follows every project from the office; does not write reports. */
  COORDINATOR = 'coordinador',
  /** The quality engineer: reads what a coordinator reads. */
  QUALITY = 'calidad',
  /** Follows the projects of her regions, and may have a project of her own to report on. */
  REGIONAL_LEADER = 'lider_regional',
  /** The civil or electrical resident on site, who writes the reports. */
  RESIDENT = 'residente',
  /** The O&M technician: visits wind farms with the native app and reports on each visit. */
  OM_TECHNICIAN = 'tecnico_oym',
  /** Safety and health at work on one project: sends the safety report by voice. */
  SAFETY_OFFICER = 'sst',
  /** Keeps the store of one project: sends the store's report by voice. */
  STOREKEEPER = 'almacenista',
}

export interface BaseEntity {
  id: string
  created_at: string
  updated_at: string
}

export interface User extends BaseEntity {
  email: string
  name?: string | null
  /**
   * The person this account holds (`people.id`), for an account of a phone that a person entered with. A person who enters
   * on a new phone is a new account: what is hers on the phone is keyed by this, not by `id`. Absent for the office's
   * email accounts, whose own id is theirs.
   */
  personId?: string
  role: UserRole
  avatar?: string | null
  /** An admin turned the native report on for this person (`app_metadata.native_report`). */
  nativeReport?: boolean
  /** An admin named this person to the audit group (`app_metadata.auditor` is exactly `true`). */
  auditor?: boolean
}
