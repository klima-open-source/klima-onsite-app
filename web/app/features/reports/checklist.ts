/**
 * What the resident is reminded to cover when speaking a report. The list is the
 * screen's prompt and the extraction's checklist at once, so what is asked and
 * what is listened for cannot drift apart. Five points, always in the same
 * order — what happened, what comes next, people, supplies, what stops the work —
 * with a short title that never changes and a description worded by the moment
 * of the day. A missing point never blocks a report.
 *
 * The values of the points that were already asked (`trabajo`, `asistencia`,
 * `problemas_logros`) are kept: the app cached on phones compares what the
 * review sends with its own list, and ignores a value it does not know.
 */
import { ReportMoment, VarianceReason } from '~/features/reports/types'

export enum ChecklistItem {
  DONE = 'trabajo',
  PLAN = 'plan',
  PEOPLE = 'asistencia',
  SUPPLIES = 'materiales',
  BLOCKERS = 'problemas_logros',
}

/** What a note of the report starts with when it says one of these: the prompt asks for it, the review looks for it. */
export enum NoteMarker {
  SAFETY = 'Seguridad:',
  ARRIVED = 'Llegó:',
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

/** What each point is called, at any hour. */
export const CHECKLIST_TITLES: Record<ChecklistItem, string> = {
  [ChecklistItem.DONE]: 'Qué se logró',
  [ChecklistItem.PLAN]: 'Qué sigue',
  [ChecklistItem.PEOPLE]: 'Personal',
  [ChecklistItem.SUPPLIES]: 'Materiales y equipos',
  [ChecklistItem.BLOCKERS]: 'Qué los frena',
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

const WORDS: Record<ChecklistItem, Record<ReportMoment, MomentWords>> = {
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

/** What to tell about a point at this moment, to read before recording. */
export function checklistLabel(item: ChecklistItem, moment: ReportMoment): string {
  return WORDS[item][moment].label
}

/** What counts as telling it: for the one reading the audio. */
export function checklistHelp(item: ChecklistItem, moment: ReportMoment): string {
  return WORDS[item][moment].help
}

/**
 * The one sentence a review leaves when points are missing, and what the app
 * cached on phones shows in place of its own: null when nothing is.
 */
export function missingLine(
  missing: readonly ChecklistItem[],
  moment: ReportMoment,
): string | null {
  const [only, ...others] = missing
  if (only === undefined) return null
  if (others.length === 0) return WORDS[only][moment].missing
  return `Te faltó contar ${missing.length} cosas. Graba otro audio o envía así.`
}
