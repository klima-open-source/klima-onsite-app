import type { Page, ProjectOption } from '~/features/assignments/types'

/**
 * Where an account stands, exactly as the database says it (`my_account_status()`): the phone reads it to know
 * whether to ask for the identity, wait for the approval or open the house.
 */
export enum AccountStatus {
  /** An account of a phone that has not claimed anyone yet. */
  UNCLAIMED = 'sin_reclamar',
  /** A claim waits for its approver. */
  PENDING = 'pendiente',
  /** It holds a role of the app. */
  ACTIVE = 'activa',
  /** The last claim was rejected or expired. */
  REJECTED = 'rechazada',
  /** Its person was retired, or moved to another phone. */
  DEACTIVATED = 'desactivada',
}

/** The roles a claim may end in. The office's are put by the operator, never by a claim. */
export enum ClaimableRole {
  RESIDENT = 'residente',
  SAFETY_OFFICER = 'sst',
  STOREKEEPER = 'almacenista',
}

/** What `claim_account` answers: the phone is told a few of these and nothing more. */
export enum ClaimOutcome {
  RECEIVED = 'recibido',
  UNKNOWN_PROJECT = 'obra_desconocida',
  CONSENT_NOT_PUBLISHED = 'consentimiento_no_publicado',
  CONSENT_OUTDATED = 'consentimiento_desactualizado',
  ALREADY_PENDING = 'solicitud_pendiente',
  TOO_MANY_CLAIMS = 'demasiadas_solicitudes',
  TOO_MANY_CODES = 'demasiados_codigos',
  CLAIMS_CLOSED = 'reclamos_cerrados',
  QUEUE_FULL = 'cola_llena',
}

export enum ClaimKind {
  NEW = 'nuevo',
  PHONE_CHANGE = 'cambio_de_telefono',
  TRANSFER = 'traslado',
}

/** Why an approver turns a claim down. The database keeps it with the decision, for the office; the claimant is told only that it was not approved. */
export enum RejectReason {
  NOT_FROM_HERE = 'no_es_de_aqui',
  WRONG_DATA = 'datos_incorrectos',
  NOT_KNOWN = 'no_lo_conozco',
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
  ALREADY_REGISTERED = 'ya_registrada',
  DUPLICATE_IN_FILE = 'duplicada_en_el_archivo',
  INVALID_CEDULA = 'cedula_invalida',
  INVALID_ROLE = 'rol_invalido',
  INVALID_DATA = 'datos_invalidos',
}

export interface ImportResult {
  /** The row's place in the list that was sent, from 0. */
  index: number
  outcome: ImportOutcome
}

/** What `POST /api/people/import` answers: one result per row, in order. */
export interface ImportReport {
  results: ImportResult[]
}

/** The admin's switch for access by cédula. */
export interface AccessSwitch {
  enabled: boolean
}

/** A person of a project as the one who may retire her sees her: no cédula, only its last four digits. */
export interface PersonOfProject {
  id: string
  name: string
  cedulaLast4: string
  company: string
  role: ClaimableRole
  status: PersonStatus
  /** Null for a person with no place on a project (retired, or her account is gone). */
  project: ProjectOption | null
  /** Since when she works on the project (or, with none, since she was registered). */
  since: string
  /** Whether the caller may retire her: a resident only a storekeeper. The database decides again when she does. */
  canRetire: boolean
}

/**
 * A card of «Personas por aprobar»: what `pending_claims()` returns and nothing else. Never the cédula or its
 * digest; the last four digits are what the approver tells two people of one name apart with.
 */
export interface PendingClaim {
  id: string
  /** The name registered for the person when she already is one and the approver may see it; else the one typed. */
  claimedName: string
  /** The registered name is not the typed one. */
  nameDiffers: boolean
  cedulaLast4: string
  company: string
  project: ProjectOption
  requestedRole: ClaimableRole
  /** The role approving would give. */
  effectiveRole: ClaimableRole
  kind: ClaimKind
  /** The cédula already has a phone. */
  cedulaLinked: boolean
  /** The person exists and her account is gone: the office reattaches her. */
  personOrphaned: boolean
  /** Another account of the approver's projects waits with the same cédula. */
  duplicatePending: boolean
  /** Beyond the approver's window: the office sees it, a resident does not. */
  heldForOffice: boolean
  canDecide: boolean
  /** Why the caller cannot decide it, in words for the screen; null when she can. */
  cannotDecideReason: string | null
  createdAt: string
}

/** A page of the approver's list, with how many pending claims she may see in all (zero on a page past the end). */
export interface PendingClaimsPage extends Page<PendingClaim> {
  total: number
}

/** The named limits of the queue, one row in the database (`claim_settings`). */
export interface ClaimLimits {
  approverWindow: number
  maxPendingPerProject: number
  maxClaimsPerProjectDay: number
  maxClaimsPerAccountDay: number
  maxClaimsPerDigestAccountDay: number
  pendingDays: number
  retentionDays: number
}

/** The bounds the database holds for one limit: what the office's screen offers, and what it refuses outside of. */
export interface LimitRange {
  min: number
  max: number
}

export interface ClaimSettings {
  /** Closed until an office account opens it. */
  claimsOpen: boolean
  /** The project's code is required to claim. Never turned off in production. */
  claimRequiresCode: boolean
  limits: ClaimLimits
  /** The bounds of each limit, read from the database so the screen keeps no copy of them. */
  ranges: Record<keyof ClaimLimits, LimitRange>
  /** Who changed the switches or the limits last, by the name she had; null if nobody ever did. */
  updatedBy: string | null
  /** When (ISO); null if nobody ever did. */
  updatedAt: string | null
}

/** The two switches of the claims, as the settings screen sends them. */
export type ClaimSwitches = Pick<ClaimSettings, 'claimsOpen' | 'claimRequiresCode'>

/** Which of the two switches. The values are the names the settings travel with. */
export enum ClaimSwitch {
  CLAIMS_OPEN = 'claimsOpen',
  REQUIRES_CODE = 'claimRequiresCode',
}

/** A switch the office asked to turn, waiting for her confirmation. */
export interface ClaimSwitchChange {
  name: ClaimSwitch
  value: boolean
}

/** The limits as a form holds them: a field may be empty while it is typed. */
export type ClaimLimitsDraft = Record<keyof ClaimLimits, number | null>

/** When the caller's project got its join code; the code itself can never be read again. */
export interface JoinCodeStatus {
  rotatedAt: string | null
}

/** A code just put on a project: the only time anyone sees it. */
export interface RotatedJoinCode {
  code: string
}
