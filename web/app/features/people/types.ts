import type { ProjectOption } from '~/features/assignments/types'

/**
 * Where an account stands, exactly as the database says it (`my_account_status()`): the phone reads it to know whether
 * the account holds a person (and so a role) or not.
 */
export enum AccountStatus {
  /** An account of a phone that no person has entered with. */
  UNCLAIMED = 'sin_reclamar',
  /** It holds a person, and so a role of the app. */
  ACTIVE = 'activa',
  /** It held a person and no longer does: she entered on another phone, her access was restored, or she was retired. */
  DEACTIVATED = 'desactivada',
}

/** Why a `DEACTIVATED` account no longer holds her (`my_account_end()`): the only thing the phone can say about it. */
export enum AccountEndReason {
  OTHER_PHONE = 'other_phone',
  ACCESS_RESTORED = 'access_restored',
  NO_LONGER_ACTIVE = 'no_longer_active',
}

/** The roles a person is registered with. The office's are put by the operator, never by a registration. */
export enum ClaimableRole {
  RESIDENT = 'residente',
  SAFETY_OFFICER = 'sst',
  STOREKEEPER = 'almacenista',
}

export enum PersonStatus {
  /** Registered, with a one-time key and no account yet (or after a reset). */
  REGISTERED = 'registrada',
  ACTIVE = 'activo',
  RETIRED = 'retirado',
}

/** What activating and entering answer, as the database says it (`access_outcome`). Only the first is a success. */
export enum AccessOutcome {
  OK = 'ok',
  INVALID_CREDENTIALS = 'credenciales_invalidas',
  LOCKED = 'bloqueada',
  UNAVAILABLE = 'no_disponible',
  CONSENT_REQUIRED = 'consentimiento_requerido',
  /** The PIN (or the key) was closed by ten failed attempts: only a reset by the resident or the office opens it. */
  RESET_REQUIRED = 'reinicio_necesario',
  /** The device account failed twenty times in all: it is closed for good and has to be replaced by a new one. */
  DEVICE_CLOSED = 'dispositivo_cerrado',
}

export enum RegisterOutcome {
  REGISTERED = 'registrada',
  ALREADY_REGISTERED = 'ya_registrada',
}

/**
 * Where a person's access by cédula stands, as the server says it. «Registrada» waits for her first sign-in with
 * the one-time key; «bloqueada» was locked by failed attempts until the office or her resident restores it.
 */
export enum AccessStatus {
  REGISTERED = 'registrada',
  ACTIVE = 'activa',
  RETIRED = 'retirada',
  BLOCKED = 'bloqueada',
}

/** What the server records about a person's access that someone should be able to read on her row. */
export enum AccessEventKind {
  REGISTERED = 'registrada',
  ACTIVATED = 'activada',
  NEW_PHONE = 'entro_en_otro_telefono',
  LOCKED = 'bloqueada_por_intentos_fallidos',
  RESET = 'acceso_restablecido',
}

export interface AccessEvent {
  kind: AccessEventKind
  /** ISO. */
  at: string
}

/**
 * A person as the list of «Personas» shows her: never her whole cédula, and the actions the server lets the
 * caller take on her (a resident only on her own project's storekeepers).
 */
export interface RegisteredPerson {
  id: string
  name: string
  cedulaLast4: string
  company: string
  role: ClaimableRole
  status: AccessStatus
  project: ProjectOption | null
  /** The latest event worth reading, or null. */
  lastEvent: AccessEvent | null
  canReset: boolean
  canRetire: boolean
  canReinstate: boolean
  canMove: boolean
  /** The office joined an email account to her; and it no longer matches (not confirmed, or no longer her field role). */
  hasLinkedEmail: boolean
  linkedEmailMismatch: boolean
  /** When she asked, from the app, for her account to be deleted (ISO), or null. */
  deletionRequestedAt: string | null
}

/** How the list is narrowed: by name or the last four digits, by status, role or project. All optional. */
export interface PeopleFilter {
  q?: string
  status?: PersonStatus
  role?: ClaimableRole
  projectId?: string
}

/** Keys the caller handed out today and the daily cap. */
export interface KeyQuota {
  used: number
  cap: number
}

/** What taking an email account away answers: how many projects it took back with it. */
export interface UnlinkReport {
  endedAssignments: number
}

/** The one-time key a registration or a reset returns, once: never read again, never stored. */
export interface ActivationKey {
  activationKey: string
}

export interface RegisteredAccess extends ActivationKey {
  person: RegisteredPerson
}

/** What the office's bulk import answers for a row (`import_outcome`): only its place and this, never the row. */
export enum ImportOutcome {
  CREATED = 'creada',
  /** A person not yet activated whose name the list corrected. */
  UPDATED = 'actualizada',
  ALREADY_REGISTERED = 'ya_registrada',
  DUPLICATE_IN_FILE = 'duplicada_en_el_archivo',
  INVALID_CEDULA = 'cedula_invalida',
  INVALID_ROLE = 'rol_invalido',
  INVALID_DATA = 'datos_invalidos',
}

/** What joining a person to an email account answers (`link_outcome`). */
export enum LinkOutcome {
  LINKED = 'unida',
  PERSON_NOT_FOUND = 'persona_no_encontrada',
  UNKNOWN_ACCOUNT = 'cuenta_desconocida',
  ACCOUNT_TAKEN = 'cuenta_ya_unida',
  /** Not confirmed, anonymous, or not the very field role the person holds. */
  NOT_ALLOWED = 'cuenta_no_permitida',
}

/** What taking an email account away from a person answers (`unlink_outcome`). */
export enum UnlinkOutcome {
  UNLINKED = 'desunida',
  PERSON_NOT_FOUND = 'persona_no_encontrada',
  NOT_LINKED = 'cuenta_no_unida',
  REASON_REQUIRED = 'motivo_requerido',
}

/** A row of the office's list as it travels: the cédula as digits, the role already mapped from the job title. */
export interface ImportRow {
  cedula: string
  name: string
  company: string
  role: ClaimableRole
  /** Absent when the project is unknown or none was given: the person is imported without one. */
  projectId?: string
  /** The email account she already has, to join to her: absent when the row has none. */
  email?: string
}

export interface ImportResult {
  /** The row's place in the list that was sent, from 0. */
  index: number
  outcome: ImportOutcome
  /** What became of the row's email, only when it had one. */
  emailOutcome?: LinkOutcome
}

/** What `POST /api/people/import` answers: one result per row, in order. */
export interface ImportReport {
  results: ImportResult[]
}

/** The admin's switch for access by cédula. */
export interface AccessSwitch {
  enabled: boolean
}

/** What «Registrar persona» sends: the project, and the cédula as the person's number (the server normalises it again). */
export interface NewPerson {
  projectId: string
  cedula: string
  name: string
  company: string
  role: ClaimableRole
}
