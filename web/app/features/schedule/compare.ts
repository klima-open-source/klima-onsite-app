/**
 * Puts what the field reports say next to what Solarverso says, and names the
 * gaps between them. Pure: the server gathers both sides and passes them in.
 *
 * The alerts are the ones a coordinator would otherwise find by reading two
 * systems side by side — and, in practice, does not find at all.
 */
import type {
  FieldStatus,
  ScheduleAlert,
  ScheduleRow,
  SolarversoProject,
  SolarversoSupply,
} from '~/features/schedule/types'
import { ScheduleAlertKind } from '~/features/schedule/types'

/** Solarverso states in which there is work on site to report. */
export const SITE_WORK_STATES = ['Construcción', 'Despliegue'] as const

/**
 * The execution phase of a farm that already runs: no work on site to report,
 * whatever its state says — Solarverso keeps finished farms in «Construcción».
 */
export const OPERATING_PHASE = 'Operación'

/** The Solarverso state of a farm that already runs. */
const OPERATING_STATE = 'Operación y Mantenimiento'

/** Supply states that mean the item is already on site. */
const ON_SITE_STATES = ['en campo', 'entregado', 'instalado'] as const

/** A project with residents and no report for this many days is flagged. */
export const STALE_AFTER_DAYS = 2

/** A delay this short is noise in a schedule of several hundred days. */
const CONTRACT_DELAY_FLOOR_DAYS = 15

const MS_PER_DAY = 86_400_000

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY)
}

/** `2026-11-30` → `30/11/2026`, read as text so no timezone can move the day. */
export function formatDay(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-')
  return `${day}/${month}/${year}`
}

export function isOnSite(supply: SolarversoSupply): boolean {
  const state = (supply.state ?? '').trim().toLowerCase()
  return ON_SITE_STATES.some((onSite) => state === onSite)
}

export function isSiteWork(project: SolarversoProject): boolean {
  return (
    project.phase !== OPERATING_PHASE && SITE_WORK_STATES.some((state) => state === project.state)
  )
}

/** Solarverso says the farm already operates: its state, or its phase whatever the state. */
export function isOperating(project: SolarversoProject): boolean {
  return project.state === OPERATING_STATE || project.phase === OPERATING_PHASE
}

/** Site work for the schedule: as Solarverso says, unless an admin keeps the project in works. */
function hasSiteWork(field: FieldStatus, project: SolarversoProject): boolean {
  return field.keepsSiteWork || isSiteWork(project)
}

/** What Solarverso says that takes the project off site work: its phase, or its state. */
function offSiteWorkAs(project: SolarversoProject): string {
  return project.phase === OPERATING_PHASE
    ? `la fase "${OPERATING_PHASE}"`
    : `"${project.state ?? 'sin estado'}"`
}

/** Supplies whose arrival date has passed without Solarverso showing them on site. */
export function overdueSupplies(project: SolarversoProject, today: string): SolarversoSupply[] {
  return project.supplies.filter(
    (supply) => supply.arrivalDate !== null && supply.arrivalDate < today && !isOnSite(supply),
  )
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * `solarversoAnswered` is false when Solarverso could not be read: then a
 * missing project means "unknown", not "not linked", and nothing is said of it.
 */
export function alertsFor(
  field: FieldStatus,
  project: SolarversoProject | null,
  today: string,
  solarversoAnswered = true,
): ScheduleAlert[] {
  const alerts: ScheduleAlert[] = []

  if (!project && solarversoAnswered) {
    alerts.push({
      kind: ScheduleAlertKind.NOT_LINKED,
      message: 'No está enlazado a un proyecto de Solarverso.',
    })
  }

  if (project && hasSiteWork(field, project) && field.residents === 0) {
    alerts.push({
      kind: ScheduleAlertKind.NO_RESIDENT,
      message: `En ${project.state?.toLowerCase()} según Solarverso, sin residente asignado en la app.`,
    })
  }

  if (field.residents > 0) {
    const days = field.lastReportDate === null ? null : daysBetween(field.lastReportDate, today)
    if (days === null) {
      alerts.push({
        kind: ScheduleAlertKind.STALE_REPORTS,
        message: 'Aún no hay reportes de obra.',
      })
    } else if (days >= STALE_AFTER_DAYS) {
      alerts.push({
        kind: ScheduleAlertKind.STALE_REPORTS,
        message: `Sin reportes hace ${days} días (último: ${formatDay(field.lastReportDate!)}).`,
      })
    }
  }

  if (!project) return alerts

  if (field.residents > 0 && !hasSiteWork(field, project) && project.state) {
    alerts.push({
      kind: ScheduleAlertKind.STATE_MISMATCH,
      message: `Tiene residentes reportando, pero Solarverso la marca en ${offSiteWorkAs(project)}.`,
    })
  }

  for (const supply of overdueSupplies(project, today)) {
    alerts.push({
      kind: ScheduleAlertKind.SUPPLY_OVERDUE,
      message: `${capitalize(supply.product)}: debía llegar el ${formatDay(supply.arrivalDate!)} y sigue en "${supply.state ?? 'sin estado'}".`,
    })
  }

  const milestone = project.nextMilestone
  if (
    milestone &&
    (milestone.isDelayed ||
      (milestone.plannedEnd !== null &&
        milestone.plannedEnd.slice(0, 10) < today &&
        (milestone.progress ?? 0) < (milestone.expectedProgress ?? 100)))
  ) {
    const progress =
      milestone.progress !== null && milestone.expectedProgress !== null
        ? ` al ${milestone.progress}% de ${milestone.expectedProgress}%`
        : ''
    const due = milestone.plannedEnd ? `, vencía el ${formatDay(milestone.plannedEnd)}` : ''
    alerts.push({
      kind: ScheduleAlertKind.MILESTONE_BEHIND,
      message: `Hito "${milestone.name}"${progress}${due}.`,
    })
  }

  if ((project.contractDelayDays ?? 0) >= CONTRACT_DELAY_FLOOR_DAYS) {
    alerts.push({
      kind: ScheduleAlertKind.CONTRACT_DELAY,
      message: `${project.contractDelayDays} días de retraso frente al contrato.`,
    })
  }

  return alerts
}

/**
 * The field state of each project's terrain, on each of its projects: whoever
 * works on any of them reports for all, so a project of a terrain is staffed,
 * reported on and blocked as the terrain is.
 */
function terrainField(field: readonly FieldStatus[]): FieldStatus[] {
  const terrains = new Map<string, FieldStatus[]>()
  for (const row of field) {
    const key = row.siteCodes.join(',')
    terrains.set(key, [...(terrains.get(key) ?? []), row])
  }
  return field.map((row) => {
    const terrain = terrains.get(row.siteCodes.join(',')) ?? [row]
    return {
      ...row,
      residents: terrain.reduce((sum, item) => sum + item.residents, 0),
      lastReportDate: terrain.reduce<string | null>(
        (last, item) =>
          item.lastReportDate !== null && (last === null || item.lastReportDate > last)
            ? item.lastReportDate
            : last,
        null,
      ),
      openBlockers: terrain.reduce((sum, item) => sum + item.openBlockers, 0),
    }
  })
}

/**
 * One row per project, the ones with the most to look at first. Projects that
 * are neither assigned to anyone nor under construction carry nothing worth a
 * coordinator's time and are left out. The projects of a terrain each show the
 * terrain's field state.
 */
export function compareSchedule(
  field: readonly FieldStatus[],
  /** Null when Solarverso could not be read. */
  projects: ReadonlyMap<number, SolarversoProject> | null,
  today: string,
): ScheduleRow[] {
  return terrainField(field)
    .map((row) => ({
      row,
      project:
        row.solarversoId === null || !projects ? null : (projects.get(row.solarversoId) ?? null),
    }))
    .filter(
      ({ row, project }) => row.residents > 0 || (project !== null && hasSiteWork(row, project)),
    )
    .map(({ row, project }) => ({
      projectId: row.projectId,
      code: row.code,
      name: row.name,
      residents: row.residents,
      lastReportDate: row.lastReportDate,
      openBlockers: row.openBlockers,
      solarverso: project,
      alerts: alertsFor(row, project, today, projects !== null),
    }))
    .sort((a, b) => b.alerts.length - a.alerts.length || a.code.localeCompare(b.code))
}
