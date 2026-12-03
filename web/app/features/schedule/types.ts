import type { LatLng } from '~/features/reports/types'
/**
 * What Solarverso (Sun Factory) says about a project, reduced to what the app
 * compares against the field reports. Solarverso is the source of truth for the
 * schedule, supplies and procedures; the app only reads it.
 */

export interface SolarversoSupply {
  /** As Solarverso names it: `paneles`, `tracker`, `shelter`… */
  product: string
  /** As Solarverso names it: `Booking`, `En zona franca`, `En Campo`… */
  state: string | null
  /** `YYYY-MM-DD`: when it is expected on site. */
  arrivalDate: string | null
}

export interface SolarversoMilestone {
  name: string
  progress: number | null
  expectedProgress: number | null
  /** `YYYY-MM-DD`. */
  plannedEnd: string | null
  /** `YYYY-MM-DD`: where Solarverso now projects it to end. Absent in copies made before it was read. */
  projectedEnd?: string | null
  isDelayed: boolean
}

/** One activity of the construction, with how much of it is done (0–100). */
export interface ScheduleActivity {
  name: string
  /** The activity's number in the work breakdown (`6.1.6`); empty when Solarverso gave none. */
  edt: string
  progress: number
}

/** A supply Solarverso follows, with its state as it writes it: «En zona franca, llegada al proyecto 2026-12-04». */
export interface ScheduleSupply {
  name: string
  text: string
}

/** An obra the daily job asks the project report of, with how many activities its report already has. */
export interface SolarversoReportTarget {
  solarversoId: number
  previousActivities: number
}

/**
 * What Solarverso's project report says, reduced to what the app shows: the construction activities in the order of
 * their breakdown number (the engineering ones are left out), the supplies by name, the overall progress and the
 * planned operation date.
 */
export interface SolarversoReport {
  plannedOperationDate: string | null
  progress: number | null
  activities: ScheduleActivity[]
  supplies: ScheduleSupply[]
}

export interface SolarversoProject {
  id: number
  name: string
  /** The project's code in Unergy's numbering (`0054`), or its base name when it has none. */
  code: string
  discordThreadId: string | null
  /** Where the work site is, from Solarverso's coordinates. */
  site: LatLng | null
  /** `Construcción`, `Despliegue`, `Operación y Mantenimiento`… */
  state: string | null
  phase: string | null
  progress: number | null
  /** `YYYY-MM-DD`: commissioning date in the current schedule, and in the contract. */
  fpoSchedule: string | null
  fpoContract: string | null
  contractDelayDays: number | null
  nextMilestone: SolarversoMilestone | null
  supplies: SolarversoSupply[]
  /** Procedures (RETIE, interventoría…) not yet complete. */
  pendingProcedures: string[]
}

export enum ScheduleAlertKind {
  /** Under construction according to Solarverso, with nobody reporting from site. */
  NO_RESIDENT = 'sin_residente',
  /** People are assigned, but the reports stopped. */
  STALE_REPORTS = 'sin_reportes',
  /** A supply was due on site and Solarverso does not show it there. */
  SUPPLY_OVERDUE = 'suministro_atrasado',
  MILESTONE_BEHIND = 'hito_atrasado',
  CONTRACT_DELAY = 'retraso_contrato',
  /** Reported in the app but not in construction according to Solarverso. */
  STATE_MISMATCH = 'estado_distinto',
  NOT_LINKED = 'sin_enlace',
}

export interface ScheduleAlert {
  kind: ScheduleAlertKind
  message: string
}

/** What the field reports say of a project, to put next to Solarverso. */
export interface FieldStatus {
  projectId: string
  code: string
  name: string
  /** The project's id in Solarverso, when linked. */
  solarversoId: number | null
  /** People working there today. With none, nobody is expected to report. */
  residents: number
  /** The last day anyone reported, up to the day asked about. */
  lastReportDate: string | null
  openBlockers: number
  /** The code of every project of its terrain, its own included: they share one field state. */
  siteCodes: string[]
  /** An admin keeps it in works: site work, whatever Solarverso says. */
  keepsSiteWork: boolean
}

/** One project, field and schedule side by side. */
export interface ScheduleRow {
  projectId: string
  code: string
  name: string
  residents: number
  lastReportDate: string | null
  openBlockers: number
  solarverso: SolarversoProject | null
  alerts: ScheduleAlert[]
}

/**
 * One project as the daily read hands it to the database. `snapshot` is the
 * project already reduced by the parser; the rest is what matches and places it.
 */
export interface SolarversoSyncItem {
  solarversoId: number
  code: string
  name: string
  discordThreadId: string | null
  site: LatLng | null
  /** Whether Solarverso has it under construction: only those are added as new. */
  underConstruction: boolean
  snapshot: SolarversoProject
}

/**
 * One project as the daily read hands it to the database to say whether it
 * already operates. Unlike `SolarversoSyncItem`, every project goes, not only
 * the ones under construction: the ones that operate are how O&M finds its farms.
 */
export interface OperatingFarmItem {
  solarversoId: number
  code: string
  name: string
  discordThreadId: string | null
  site: LatLng | null
  inOperation: boolean
  snapshot: SolarversoProject
}

/** What a copy of Solarverso did: the projects, and the farms that operate (null when that second call failed). */
export interface SolarversoSyncResult {
  updated: number
  added: number
  farms: { updated: number; added: number } | null
}

export interface ScheduleOverview {
  /** When the app last copied Solarverso (ISO), or null when it never has. */
  syncedAt: string | null
  rows: ScheduleRow[]
}

/**
 * How a milestone stands against its plan. `NO_PLAN` is not a verdict: Solarverso gave nothing to compare
 * against (or nothing done to compare), so it is never read as ahead or behind.
 */
export enum MilestoneStatus {
  AHEAD = 'ahead',
  ON_TRACK = 'on_track',
  BEHIND = 'behind',
  NO_PLAN = 'no_plan',
}

/** One milestone of an obra, done against expected, in percentage points. */
export interface MilestoneProgress {
  name: string
  progress: number | null
  expected: number | null
  /** `progress − expected`; null whenever either is missing. */
  delta: number | null
  status: MilestoneStatus
  /** `YYYY-MM-DD` of the plan, and of where Solarverso now projects the end; null when not given. */
  plannedEnd: string | null
  projectedEnd: string | null
  /** Solarverso itself says it is delayed. */
  delayed: boolean
}

/**
 * How an obra stands against its schedule, from the copy of Solarverso the app keeps
 * (`GET /api/projects/:id/schedule`). `syncedAt` is when that copy was read: null when the obra has none yet.
 * The milestones come most behind first, the ones without a plan last.
 */
export interface ProjectSchedule {
  projectId: string
  /** The obra's overall progress, in percent. */
  progress: number | null
  milestones: MilestoneProgress[]
  /** The construction activities, in the order of their breakdown number; empty before the report was ever read. */
  activities: ScheduleActivity[]
  plannedOperationDate: string | null
  /** The supplies, by name. */
  supplies: ScheduleSupply[]
  /** When the data were read: the older of the copy of the projects and the report, when there is one. */
  syncedAt: string | null
}
