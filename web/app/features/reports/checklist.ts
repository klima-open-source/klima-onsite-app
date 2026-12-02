/**
 * What the resident is reminded to cover when speaking a report. The list is the
 * screen's prompt and the extraction's checklist at once, so what is asked and
 * what is listened for cannot drift apart. Five points, always in the same
 * order — what happened, what comes next, people, supplies, what stops the work —
 * with a short title that never changes and a description worded by the moment
 * of the day. A missing point never blocks a report.
 *
 * The SST and the storekeeper report the same way with lists of their own
 * (`checklistFor`): five points of safety, four of the store. Every point of
 * every list has a value of its own, so a review's marks name one point of one
 * report.
 *
 * The values of the points that were already asked (`trabajo`, `asistencia`,
 * `problemas_logros`) are kept: the app cached on phones compares what the
 * review sends with its own list, and ignores a value it does not know.
 */
import {
  ReportMoment,
  ReportType,
  SafetyObservationKind,
  VarianceReason,
} from '~/features/reports/types'
import type { NewBlocker } from '~/features/reports/schemas'
import { UserRole } from '~/types/user'

export enum ChecklistItem {
  DONE = 'trabajo',
  PLAN = 'plan',
  PEOPLE = 'asistencia',
  SUPPLIES = 'materiales',
  BLOCKERS = 'problemas_logros',
}

/** The safety report's points: the talk, protection and permits, hazards, incidents, what to correct. */
export enum SafetyPoint {
  TALK = 'charla',
  PROTECTION = 'proteccion',
  HAZARDS = 'riesgos',
  INCIDENTS = 'incidentes',
  PENDING = 'pendientes',
}

/** The store report's points: what moved unlogged, what runs low, what is expected, what does not add up. */
export enum StorePoint {
  MOVEMENTS = 'movimientos',
  RUNNING_LOW = 'por_agotarse',
  EXPECTED = 'esperado',
  ISSUES = 'novedades',
}

/** A point of any report's list. */
export type ReportPoint = ChecklistItem | SafetyPoint | StorePoint

/** What a note of the report starts with when it says one of these: the prompt asks for it, the review looks for it. */
export enum NoteMarker {
  SAFETY = 'Seguridad:',
  ARRIVED = 'Llegó:',
  /** The store: what came in or went out without being logged. */
  MOVED = 'Movimiento:',
  /** The store: what is about to run out. */
  RUNNING_LOW = 'Por agotarse:',
  /** The store: what is expected to arrive, and when. */
  EXPECTED = 'Llega:',
  /**
   * The SST: a quiet day, said in so many words. Never the safety marker, which
   * means an accident or a near miss (the day's message keeps such a report longest).
   */
  NO_INCIDENTS = 'Sin incidentes',
}

/**
 * Whether a note starts with the marker: at the start of the notes or of a
 * sentence, never inside another one («la interventoría llegó: a las 9»).
 */
export function notesSay(notes: string | null, marker: NoteMarker): boolean {
  return (notes ?? '')
    .split(/[.;\n]+/)
    .some((note) => note.trim().toLowerCase().startsWith(marker.toLowerCase()))
}

/**
 * The reasons a site report gives a blocker or a missed activity: every one but
 * the SST's, which is never offered to a resident's review.
 */
export const SITE_REASONS: readonly VarianceReason[] = Object.values(VarianceReason).filter(
  (reason) => reason !== VarianceReason.SAFETY_WORK,
)

const SAFETY_REASONS: readonly VarianceReason[] = [VarianceReason.SAFETY_WORK]

/**
 * The blockers a report of each type may open: a site report any reason but
 * the SST's, an SST's only its pending items of safety, a store report only
 * what does not add up (public order). The database holds the same rule
 * (`report_may_open`, on every path): a report that opens another is refused.
 */
const OPENABLE_REASONS: Record<ReportType, readonly VarianceReason[]> = {
  [ReportType.SITE]: SITE_REASONS,
  [ReportType.SAFETY]: SAFETY_REASONS,
  [ReportType.STORE]: [VarianceReason.SECURITY],
}

/**
 * The open blockers a report of each type may close, and so the ones it is
 * shown: a site report the site's, an SST's its pending items of safety, a
 * store report none. The database holds the same rule (`report_may_close`).
 */
const CLOSABLE_REASONS: Record<ReportType, readonly VarianceReason[]> = {
  [ReportType.SITE]: SITE_REASONS,
  [ReportType.SAFETY]: SAFETY_REASONS,
  [ReportType.STORE]: [],
}

export function reasonsOpenedBy(type: ReportType): readonly VarianceReason[] {
  return OPENABLE_REASONS[type]
}

export function reasonsClosedBy(type: ReportType): readonly VarianceReason[] {
  return CLOSABLE_REASONS[type]
}

/**
 * What a report of this type keeps of the blockers it lists: the new ones of a
 * reason it may open, and the closings of an open blocker (`open`, with its
 * reason) it may close — an id that is no open blocker of the project stays, as
 * the database ignores it. The rest is left out, and counted.
 */
export function ownBlockers(
  type: ReportType,
  listed: { newBlockers: readonly NewBlocker[]; closedBlockerIds: readonly string[] },
  open: ReadonlyArray<{ id: string; category: VarianceReason }>,
): {
  newBlockers: NewBlocker[]
  closedBlockerIds: string[]
  leftOutNew: number
  leftOutClosed: string[]
} {
  const theirs = (id: string) =>
    !open.some((blocker) => blocker.id === id && !reasonsClosedBy(type).includes(blocker.category))
  const newBlockers = listed.newBlockers.filter((blocker) =>
    reasonsOpenedBy(type).includes(blocker.category),
  )
  return {
    newBlockers,
    closedBlockerIds: listed.closedBlockerIds.filter(theirs),
    leftOutNew: listed.newBlockers.length - newBlockers.length,
    leftOutClosed: listed.closedBlockerIds.filter((id) => !theirs(id)),
  }
}

/** The point of the safety report each kind of observation answers. */
const OBSERVATION_POINTS: Record<SafetyObservationKind, SafetyPoint> = {
  [SafetyObservationKind.MISSING_PPE]: SafetyPoint.PROTECTION,
  [SafetyObservationKind.MISSING_PERMIT]: SafetyPoint.PROTECTION,
  [SafetyObservationKind.UNSAFE_CONDITION]: SafetyPoint.HAZARDS,
  [SafetyObservationKind.UNSAFE_ACT]: SafetyPoint.HAZARDS,
}

/** The point an SST's observation belongs to: protection and permits, or hazards. */
export function pointOfObservation(kind: SafetyObservationKind): SafetyPoint {
  return OBSERVATION_POINTS[kind]
}

/** The blockers that are a missing material or machine: supplies, not what stops the work. */
const SUPPLY_CATEGORIES: readonly VarianceReason[] = [
  VarianceReason.MATERIALS,
  VarianceReason.EQUIPMENT,
]

/** The point a blocker belongs to. */
export function pointOfBlocker(category: VarianceReason): ChecklistItem {
  return SUPPLY_CATEGORIES.includes(category) ? ChecklistItem.SUPPLIES : ChecklistItem.BLOCKERS
}

/** The five points, in the order the office reads them. */
export const CHECKLIST: readonly ChecklistItem[] = [
  ChecklistItem.DONE,
  ChecklistItem.PLAN,
  ChecklistItem.PEOPLE,
  ChecklistItem.SUPPLIES,
  ChecklistItem.BLOCKERS,
]

const SAFETY_CHECKLIST: readonly SafetyPoint[] = [
  SafetyPoint.TALK,
  SafetyPoint.PROTECTION,
  SafetyPoint.HAZARDS,
  SafetyPoint.INCIDENTS,
  SafetyPoint.PENDING,
]

const STORE_CHECKLIST: readonly StorePoint[] = [
  StorePoint.MOVEMENTS,
  StorePoint.RUNNING_LOW,
  StorePoint.EXPECTED,
  StorePoint.ISSUES,
]

const CHECKLISTS: Record<ReportType, readonly ReportPoint[]> = {
  [ReportType.SITE]: CHECKLIST,
  [ReportType.SAFETY]: SAFETY_CHECKLIST,
  [ReportType.STORE]: STORE_CHECKLIST,
}

/** The points a report of this type asks for, in the order the office reads them. */
export function checklistFor(type: ReportType): readonly ReportPoint[] {
  return CHECKLISTS[type]
}

/**
 * Whose report a person sends, by their role: the database stamps the same
 * (`stamp_report_type`), so the screen asks for the list the review will listen for.
 */
export function reportTypeOf(role: string | null | undefined): ReportType {
  if (role === UserRole.SAFETY_OFFICER) return ReportType.SAFETY
  if (role === UserRole.STOREKEEPER) return ReportType.STORE
  return ReportType.SITE
}

/** What each point is called, at any hour. */
export const CHECKLIST_TITLES: Record<ReportPoint, string> = {
  [ChecklistItem.DONE]: 'Qué se logró',
  [ChecklistItem.PLAN]: 'Qué sigue',
  [ChecklistItem.PEOPLE]: 'Personal',
  [ChecklistItem.SUPPLIES]: 'Materiales y equipos',
  [ChecklistItem.BLOCKERS]: 'Qué los frena',
  [SafetyPoint.TALK]: 'Charla',
  [SafetyPoint.PROTECTION]: 'Protección y permisos',
  [SafetyPoint.HAZARDS]: 'Riesgos',
  [SafetyPoint.INCIDENTS]: 'Incidentes',
  [SafetyPoint.PENDING]: 'Pendientes',
  [StorePoint.MOVEMENTS]: 'Movimientos',
  [StorePoint.RUNNING_LOW]: 'Por agotarse',
  [StorePoint.EXPECTED]: 'Lo que llega',
  [StorePoint.ISSUES]: 'Novedades',
}

interface MomentWords {
  /** What to tell: eight words at most, no question mark. */
  label: string
  /** What counts, for the one who reads the audio. */
  help: string
  /** The sentence for the status line when only this point is missing. */
  missing: string
}

const BLOCKERS_WORDS: MomentWords = {
  label: 'Qué los frena y si hubo accidentes',
  help: 'Lluvia, permisos, comunidad, daños; también casi accidentes.',
  missing: 'Te faltó contar si algo los frena o hubo accidentes.',
}

/** The same words at every moment: a point the hour does not change. */
function allDay(words: MomentWords): Record<ReportMoment, MomentWords> {
  return {
    [ReportMoment.MORNING]: words,
    [ReportMoment.MIDDAY]: words,
    [ReportMoment.AFTERNOON]: words,
  }
}

const PENDING_WORDS: MomentWords = {
  label: 'Qué falta corregir y quién',
  help: 'Quién lo corrige y para cuándo.',
  missing: 'Te faltó contar qué falta corregir y quién.',
}

/**
 * The SST reports in the morning and the afternoon (one at midday counts too):
 * the talk and what was seen read the same all day; by the afternoon, what is
 * pending is what is left.
 */
const SAFETY_WORDS: Record<SafetyPoint, Record<ReportMoment, MomentWords>> = {
  [SafetyPoint.TALK]: allDay({
    label: 'La charla de hoy',
    help: 'Si se dio, el tema y cuántos asistieron.',
    missing: 'Te faltó contar la charla de hoy.',
  }),
  [SafetyPoint.PROTECTION]: allDay({
    label: 'Personal, protección y permisos',
    help: 'Si todos tienen sus elementos y los permisos de trabajo al día: alturas, eléctrico, excavación.',
    missing: 'Te faltó contar si todos tienen protección y permisos.',
  }),
  [SafetyPoint.HAZARDS]: allDay({
    label: 'Riesgos que viste',
    help: 'Condiciones o actos inseguros, y dónde.',
    missing: 'Te faltó contar qué riesgos viste.',
  }),
  [SafetyPoint.INCIDENTS]: allDay({
    label: 'Incidentes o casi accidentes',
    help: 'Qué pasó y a quién, o que no hubo.',
    missing: 'Te faltó contar si hubo incidentes.',
  }),
  [SafetyPoint.PENDING]: {
    [ReportMoment.MORNING]: PENDING_WORDS,
    [ReportMoment.MIDDAY]: PENDING_WORDS,
    [ReportMoment.AFTERNOON]: {
      label: 'Qué quedó por corregir y quién',
      help: 'Quién lo corrige y para cuándo; lo ya corregido, también.',
      missing: 'Te faltó contar qué quedó por corregir.',
    },
  },
}

/** The storekeeper reports once a day, from 11:00: the same words at any hour. */
const STORE_WORDS: Record<StorePoint, Record<ReportMoment, MomentWords>> = {
  [StorePoint.MOVEMENTS]: allDay({
    label: 'Qué entró y salió que no registraste',
    help: 'Lo que no quedó registrado: qué, cuánto y para quién.',
    missing: 'Te faltó contar qué entró o salió sin registrar.',
  }),
  [StorePoint.RUNNING_LOW]: allDay({
    label: 'Qué está por agotarse',
    help: 'Tornillería, conectores, cable, combustible.',
    missing: 'Te faltó contar qué está por agotarse.',
  }),
  [StorePoint.EXPECTED]: allDay({
    label: 'Qué se espera que llegue',
    help: 'Qué y cuándo, para que el residente lo sepa.',
    missing: 'Te faltó contar qué se espera que llegue.',
  }),
  [StorePoint.ISSUES]: allDay({
    label: 'Faltantes, daños o algo que no cuadra',
    help: 'También herramienta prestada sin devolver.',
    missing: 'Te faltó contar si hubo faltantes o daños.',
  }),
}

const SITE_WORDS: Record<ChecklistItem, Record<ReportMoment, MomentWords>> = {
  [ChecklistItem.DONE]: {
    [ReportMoment.MORNING]: {
      label: 'Cómo encontraron la obra',
      help: 'Lo que quedó de ayer, el clima, daños o faltantes.',
      missing: 'Te faltó contar cómo encontraron la obra.',
    },
    [ReportMoment.MIDDAY]: {
      label: 'Qué lograron en la mañana',
      help: 'Con cantidades: hincas, mesas, módulos, metros.',
      missing: 'Te faltó contar qué lograron.',
    },
    [ReportMoment.AFTERNOON]: {
      label: 'Qué lograron en la tarde',
      help: 'Con cantidades: hincas, mesas, módulos, metros.',
      missing: 'Te faltó contar qué lograron.',
    },
  },
  [ChecklistItem.PLAN]: {
    [ReportMoment.MORNING]: {
      label: 'Qué harán hasta el mediodía',
      help: 'Frentes, cuadrillas y cuánto esperan avanzar.',
      missing: 'Te faltó contar qué harán hasta el mediodía.',
    },
    [ReportMoment.MIDDAY]: {
      label: 'Qué harán en la tarde',
      help: 'Frentes, cuadrillas y cuánto esperan avanzar.',
      missing: 'Te faltó contar qué harán en la tarde.',
    },
    [ReportMoment.AFTERNOON]: {
      label: 'Qué harán mañana',
      help: 'Lo primero de mañana y qué necesitan listo.',
      missing: 'Te faltó contar qué harán mañana.',
    },
  },
  [ChecklistItem.PEOPLE]: {
    [ReportMoment.MORNING]: {
      label: 'Si llegó toda la gente',
      help: 'Cuántos por cuadrilla o contratista, y quién faltó.',
      missing: 'Te faltó contar si está toda la gente.',
    },
    [ReportMoment.MIDDAY]: {
      label: 'Si sigue toda la gente',
      help: 'Quién llegó tarde o se fue.',
      missing: 'Te faltó contar si está toda la gente.',
    },
    [ReportMoment.AFTERNOON]: {
      label: 'La gente de hoy y horas extra',
      help: 'Quién faltó, quién se queda más tarde y cuántas horas.',
      missing: 'Te faltó contar la gente y las horas extra.',
    },
  },
  [ChecklistItem.SUPPLIES]: {
    [ReportMoment.MORNING]: {
      label: 'Qué materiales o equipos faltan',
      help: 'Lo que no llegó o la máquina varada.',
      missing: 'Te faltó contar si falta material o equipo.',
    },
    [ReportMoment.MIDDAY]: {
      label: 'Qué material llegó y qué falta',
      help: 'Si llegó algo, la remisión en una foto.',
      missing: 'Te faltó contar si falta material o equipo.',
    },
    [ReportMoment.AFTERNOON]: {
      label: 'Qué materiales necesitan para mañana',
      help: 'Pídelo hoy: lo que no llega frena mañana.',
      missing: 'Te faltó contar qué material necesitan mañana.',
    },
  },
  [ChecklistItem.BLOCKERS]: {
    [ReportMoment.MORNING]: {
      ...BLOCKERS_WORDS,
      help: 'Y el tema de la charla de seguridad.',
    },
    [ReportMoment.MIDDAY]: BLOCKERS_WORDS,
    [ReportMoment.AFTERNOON]: BLOCKERS_WORDS,
  },
}

const WORDS: Record<ReportPoint, Record<ReportMoment, MomentWords>> = {
  ...SITE_WORDS,
  ...SAFETY_WORDS,
  ...STORE_WORDS,
}

/** What to tell about a point at this moment, to read before recording. */
export function checklistLabel(item: ReportPoint, moment: ReportMoment): string {
  return WORDS[item][moment].label
}

/** What counts as telling it: for the one reading the audio. */
export function checklistHelp(item: ReportPoint, moment: ReportMoment): string {
  return WORDS[item][moment].help
}

/**
 * The one sentence a review leaves when points are missing, and what the app
 * cached on phones shows in place of its own: null when nothing is.
 */
export function missingLine(missing: readonly ReportPoint[], moment: ReportMoment): string | null {
  const [only, ...others] = missing
  if (only === undefined) return null
  if (others.length === 0) return WORDS[only][moment].missing
  return `Te faltó contar ${missing.length} cosas. Graba otro audio o envía así.`
}
