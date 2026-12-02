import type { Region } from '~/features/assignments/types'
import type { PushTarget } from '~/features/reports/schemas'

/**
 * The vocabulary of a site report. The enum values are the domain's own words —
 * they are what the database stores and what the glossary in
 * `docs/ARCHITECTURE.md` lists — so a value read in a SQL console means the
 * same thing as one read here.
 */

/** The part of the day a report was written in; the server names it from the capture time. */
export enum ReportMoment {
  MORNING = 'manana',
  MIDDAY = 'mediodia',
  AFTERNOON = 'tarde',
}

/**
 * Whose report it is, which decides its list of points: the site's (a resident's, a regional leader's or
 * an admin's), the SST's or the storekeeper's. The database stamps it from the sender's role, never from
 * what the phone says.
 */
export enum ReportType {
  SITE = 'obra',
  SAFETY = 'sst',
  STORE = 'almacen',
}

/** What an SST saw of protection, permits and hazards. */
export enum SafetyObservationKind {
  UNSAFE_CONDITION = 'condicion_insegura',
  UNSAFE_ACT = 'acto_inseguro',
  MISSING_PPE = 'epp_faltante',
  MISSING_PERMIT = 'permiso_faltante',
}

/** Whether a report was written on the project's site, as the server stamped it. */
export enum SiteStatus {
  ON_SITE = 'en_obra',
  OFF_SITE = 'fuera_de_obra',
  UNKNOWN = 'sin_ubicacion',
}

export enum Weather {
  SUNNY = 'soleado',
  CLOUDY = 'nublado',
  RAIN = 'lluvia',
  STORM = 'tormenta',
}

export enum ActivityStatus {
  /** Committed to in the morning; nothing is known about its outcome yet. */
  PLANNED = 'planeada',
  DONE = 'hecha',
  PARTIAL = 'parcial',
  NOT_DONE = 'no_hecha',
}

/**
 * Why a commitment was missed. One list for both a missed activity and a
 * blocker, so the weekly "what keeps stopping us" count adds up across the two.
 */
export enum VarianceReason {
  WEATHER = 'clima',
  MATERIALS = 'materiales',
  STAFF = 'personal',
  EQUIPMENT = 'maquinaria',
  PAYMENTS = 'pagos',
  DESIGN = 'diseno',
  PERMITS = 'tramites',
  SECURITY = 'seguridad',
  LAND = 'predio',
  OTHER = 'otro',
  /** What an SST asks to correct: never offered to a resident's review. */
  SAFETY_WORK = 'seguridad_trabajo',
}

export enum MediaKind {
  PHOTO = 'foto',
  AUDIO = 'audio',
}

export enum BlockerStatus {
  OPEN = 'abierto',
  CLOSED = 'cerrado',
}

export interface LatLng {
  latitude: number
  longitude: number
}

export interface Blocker {
  id: string
  projectId: string
  description: string
  category: VarianceReason
  owner: string | null
  /** `YYYY-MM-DD`. */
  dueDate: string | null
  status: BlockerStatus
  createdAt: string
}

/**
 * A blocker the person opened with her own reports, and what became of it:
 * «Lo que pediste». Who closed it is the name the closing report was signed
 * with, as the board names who reported; null when that report cannot be read.
 */
export interface MyBlocker {
  id: string
  description: string
  category: VarianceReason
  status: BlockerStatus
  openedAt: string
  closedAt: string | null
  closedByName: string | null
}

export interface Project {
  id: string
  code: string
  name: string
  /** Null until an admin sets it. */
  region: Region | null
  openBlockers: Blocker[]
  /** Where the work site is; null when nobody has placed it. */
  site: LatLng | null
  /**
   * The code of every project of its terrain, its own included: its reports go
   * to all of them. Missing from a copy the previous app kept on the phone,
   * which reads as a project alone until the server answers.
   */
  siteCodes?: string[]
  /** Those of them with a Discord thread: where its reports are posted. Missing as above. */
  siteThreadCodes?: string[]
}

/** One moment of a project's day on the board: how many reports, and the last one's time, author and stamp. */
export interface MomentCell {
  reports: number
  /** ISO. */
  lastAt: string
  lastBy: string
  siteStatus: SiteStatus
}

/**
 * One row of the board: a terrain on a given day, by moments — a project alone,
 * or the projects that share a piece of land, named by the one of lowest code.
 */
export interface BoardRow {
  /** The project of lowest code: its day is the terrain's. */
  projectId: string
  code: string
  name: string
  region: Region | null
  /** Who works on any of its projects. With nobody, nobody is expected to report. */
  assignees: string[]
  /** Null for a moment nobody reported. */
  moments: Record<ReportMoment, MomentCell | null>
  /** What is stopping the work: up to three open blockers, the oldest first. */
  openBlockers: string[]
  /** The code of every project of the terrain, in order; just its own for a project alone. */
  siteCodes: string[]
  /**
   * The SST's pending items of safety still open, up to three, the oldest first:
   * on the board until they are closed, whatever day it shows.
   */
  safetyPendings: string[]
}

/**
 * The board as the database adds it up: one row per terrain and moment that
 * has reports, and one without a moment for a terrain with none that day.
 */
export interface BoardMomentRow {
  projectId: string
  code: string
  name: string
  region: Region | null
  assignees: string[]
  moment: ReportMoment | null
  reports: number
  lastAt: string | null
  lastBy: string | null
  lastSiteStatus: SiteStatus | null
  openBlockers: string[]
  siteCodes: string[]
  safetyPendings: string[]
}

/** A terrain's day as the Discord message tells it, whole, for the board. */
export interface DayText {
  text: string
}

/** The project a reminder names: «0054 · Magangué Occidente». */
export interface ReminderProject {
  code: string
  name: string
}

/** One phone of someone who has not sent the report a reminder is about. */
export interface PendingReminderRow {
  userId: string
  /** Empty when nobody recorded the person's name. */
  firstName: string
  subscription: PushTarget
}

/** ...a moment's report, on the project they work on. */
export interface PendingMomentReminderRow extends PendingReminderRow {
  project: ReminderProject
}

/** One person to remind, once, on every phone they asked to be reminded on. */
export type PendingReminder<Row extends PendingReminderRow = PendingReminderRow> = Omit<
  Row,
  'subscription'
> & {
  subscriptions: PushTarget[]
}

/** Whether this phone reminds this person of a missing report. */
export enum PushState {
  /** Notifications cannot arrive here (or the phone has not said yet): nothing is offered. */
  UNSUPPORTED = 'no_disponible',
  ASKABLE = 'por_preguntar',
  ENABLED = 'activado',
  /** «Ahora no», or notifications refused in the browser. */
  DECLINED = 'rechazado',
}

/** What the phone says about notifications, for `pushState` to decide. */
export interface PushStatus {
  /** Push can reach this browser — on an iPhone, only with the app installed. */
  supported: boolean
  permission: NotificationPermission
  /** The subscription on this phone is this person's; null until the phone has answered. */
  subscribed: boolean | null
  /** The person said «Ahora no» on this phone. */
  declined: boolean
}
