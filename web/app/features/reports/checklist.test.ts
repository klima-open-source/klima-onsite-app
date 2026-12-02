import { describe, expect, it } from 'vitest'
import {
  CHECKLIST,
  CHECKLIST_TITLES,
  checklistFor,
  checklistHelp,
  checklistLabel,
  ChecklistItem,
  missingLine,
  NoteMarker,
  pointOfBlocker,
  notesSay,
  ownBlockers,
  pointOfObservation,
  reasonsClosedBy,
  reasonsOpenedBy,
  reportTypeOf,
  SafetyPoint,
  StorePoint,
} from '~/features/reports/checklist'
import {
  ReportMoment,
  ReportType,
  SafetyObservationKind,
  VarianceReason,
} from '~/features/reports/types'
import { UserRole } from '~/types/user'

const MOMENTS = Object.values(ReportMoment)

describe('CHECKLIST', () => {
  it('five points, same order at every moment', () => {
    expect(CHECKLIST).toEqual([
      ChecklistItem.DONE,
      ChecklistItem.PLAN,
      ChecklistItem.PEOPLE,
      ChecklistItem.SUPPLIES,
      ChecklistItem.BLOCKERS,
    ])
    expect(Object.values(ChecklistItem).sort()).toEqual([...CHECKLIST].sort())
  })

  it('has one short title each, fixed through the day', () => {
    expect(CHECKLIST.map((item) => CHECKLIST_TITLES[item])).toEqual([
      'Qué se logró',
      'Qué sigue',
      'Personal',
      'Materiales y equipos',
      'Qué los frena',
    ])
  })

  it('the old values trabajo, asistencia and problemas_logros are kept', () => {
    expect(ChecklistItem.DONE).toBe('trabajo')
    expect(ChecklistItem.PEOPLE).toBe('asistencia')
    expect(ChecklistItem.BLOCKERS).toBe('problemas_logros')
    expect(ChecklistItem.PLAN).toBe('plan')
    expect(ChecklistItem.SUPPLIES).toBe('materiales')
  })

  it('every label has at most eight words and no question mark', () => {
    for (const moment of MOMENTS) {
      for (const item of CHECKLIST) {
        const label = checklistLabel(item, moment)
        expect(label.split(/\s+/).length).toBeLessThanOrEqual(8)
        expect(label).not.toMatch(/[¿?]/)
        expect(checklistHelp(item, moment)).not.toBe('')
      }
    }
  })

  it('words each point by the moment', () => {
    expect(checklistLabel(ChecklistItem.DONE, ReportMoment.MORNING)).toBe('Cómo encontraron la obra')
    expect(checklistLabel(ChecklistItem.DONE, ReportMoment.MIDDAY)).toBe('Qué lograron en la mañana')
    expect(checklistLabel(ChecklistItem.PLAN, ReportMoment.AFTERNOON)).toBe('Qué harán mañana')
  })

  it('overtime is asked only in the afternoon', () => {
    expect(checklistLabel(ChecklistItem.PEOPLE, ReportMoment.MORNING)).not.toMatch(/horas extra/i)
    expect(checklistLabel(ChecklistItem.PEOPLE, ReportMoment.MIDDAY)).not.toMatch(/horas extra/i)
    expect(checklistLabel(ChecklistItem.PEOPLE, ReportMoment.AFTERNOON)).toMatch(/horas extra/i)
  })
})

describe('missingLine', () => {
  it('is null when nothing is missing', () => {
    expect(missingLine([], ReportMoment.MORNING)).toBeNull()
  })

  it('names the one missing point, by the moment', () => {
    expect(missingLine([ChecklistItem.DONE], ReportMoment.MORNING)).toBe(
      'Te faltó contar cómo encontraron la obra.',
    )
    expect(missingLine([ChecklistItem.DONE], ReportMoment.AFTERNOON)).toBe(
      'Te faltó contar qué lograron.',
    )
    expect(missingLine([ChecklistItem.PLAN], ReportMoment.MIDDAY)).toBe(
      'Te faltó contar qué harán en la tarde.',
    )
    expect(missingLine([ChecklistItem.PEOPLE], ReportMoment.AFTERNOON)).toBe(
      'Te faltó contar la gente y las horas extra.',
    )
    expect(missingLine([ChecklistItem.SUPPLIES], ReportMoment.AFTERNOON)).toBe(
      'Te faltó contar qué material necesitan mañana.',
    )
    expect(missingLine([ChecklistItem.BLOCKERS], ReportMoment.MORNING)).toBe(
      'Te faltó contar si algo los frena o hubo accidentes.',
    )
  })

  it('counts when two or more are missing', () => {
    expect(
      missingLine([ChecklistItem.DONE, ChecklistItem.PLAN, ChecklistItem.PEOPLE], ReportMoment.MIDDAY),
    ).toBe('Te faltó contar 3 cosas. Graba otro audio o envía así.')
  })
})

describe('pointOfBlocker', () => {
  it('a missing material or machine belongs to supplies, any other blocker to what stops the work', () => {
    expect(pointOfBlocker(VarianceReason.MATERIALS)).toBe(ChecklistItem.SUPPLIES)
    expect(pointOfBlocker(VarianceReason.EQUIPMENT)).toBe(ChecklistItem.SUPPLIES)
    for (const category of [VarianceReason.WEATHER, VarianceReason.PERMITS, VarianceReason.OTHER]) {
      expect(pointOfBlocker(category)).toBe(ChecklistItem.BLOCKERS)
    }
  })

  it('has one marker per kind of note', () => {
    expect(NoteMarker.SAFETY).toBe('Seguridad:')
    expect(NoteMarker.ARRIVED).toBe('Llegó:')
  })
})

describe('checklistFor: each role its own list', () => {
  it('the site report is the resident\'s five points, unchanged', () => {
    expect(checklistFor(ReportType.SITE)).toBe(CHECKLIST)
  })

  it('the safety report: five points, with a short title each', () => {
    expect(checklistFor(ReportType.SAFETY)).toEqual([
      SafetyPoint.TALK,
      SafetyPoint.PROTECTION,
      SafetyPoint.HAZARDS,
      SafetyPoint.INCIDENTS,
      SafetyPoint.PENDING,
    ])
    expect(checklistFor(ReportType.SAFETY).map((point) => CHECKLIST_TITLES[point])).toEqual([
      'Charla',
      'Protección y permisos',
      'Riesgos',
      'Incidentes',
      'Pendientes',
    ])
    expect(Object.values(SafetyPoint).toSorted()).toEqual([...checklistFor(ReportType.SAFETY)].toSorted())
  })

  it('the store report: four points, with a short title each', () => {
    expect(checklistFor(ReportType.STORE)).toEqual([
      StorePoint.MOVEMENTS,
      StorePoint.RUNNING_LOW,
      StorePoint.EXPECTED,
      StorePoint.ISSUES,
    ])
    expect(checklistFor(ReportType.STORE).map((point) => CHECKLIST_TITLES[point])).toEqual([
      'Movimientos',
      'Por agotarse',
      'Lo que llega',
      'Novedades',
    ])
    expect(Object.values(StorePoint).toSorted()).toEqual([...checklistFor(ReportType.STORE)].toSorted())
  })

  it('no point is in two lists: a value names one point of one report', () => {
    const all = Object.values(ReportType).flatMap((type) => checklistFor(type))
    expect(new Set(all).size).toBe(all.length)
  })

  it('every phrase has at most eight words and no question mark, and every point says what counts', () => {
    for (const type of Object.values(ReportType)) {
      for (const moment of MOMENTS) {
        for (const point of checklistFor(type)) {
          const label = checklistLabel(point, moment)
          expect(label.split(/\s+/).length).toBeLessThanOrEqual(8)
          expect(label).not.toMatch(/[¿?]/)
          expect(checklistHelp(point, moment)).not.toBe('')
        }
      }
    }
  })

  it('the safety points in the owner\'s words, the pending ones by the moment', () => {
    expect(checklistLabel(SafetyPoint.TALK, ReportMoment.MORNING)).toBe('La charla de hoy')
    expect(checklistHelp(SafetyPoint.TALK, ReportMoment.MORNING)).toMatch(/cuántos asistieron/)
    expect(checklistHelp(SafetyPoint.PROTECTION, ReportMoment.MORNING)).toMatch(/alturas, eléctrico, excavación/)
    expect(checklistLabel(SafetyPoint.PENDING, ReportMoment.MORNING)).toBe('Qué falta corregir y quién')
    expect(checklistLabel(SafetyPoint.PENDING, ReportMoment.AFTERNOON)).toBe('Qué quedó por corregir y quién')
    expect(checklistHelp(SafetyPoint.PENDING, ReportMoment.AFTERNOON)).toMatch(/para cuándo/)
  })

  it('the store points in the owner\'s words', () => {
    expect(checklistLabel(StorePoint.MOVEMENTS, ReportMoment.AFTERNOON)).toBe('Qué entró y salió que no registraste')
    expect(checklistLabel(StorePoint.ISSUES, ReportMoment.AFTERNOON)).toBe('Faltantes, daños o algo que no cuadra')
    expect(checklistHelp(StorePoint.ISSUES, ReportMoment.AFTERNOON)).toMatch(/herramienta prestada sin devolver/)
  })

  it('names the one missing point of any report, and counts two or more', () => {
    expect(missingLine([SafetyPoint.TALK], ReportMoment.MORNING)).toBe('Te faltó contar la charla de hoy.')
    expect(missingLine([SafetyPoint.PROTECTION], ReportMoment.MORNING)).toBe(
      'Te faltó contar si todos tienen protección y permisos.',
    )
    expect(missingLine([SafetyPoint.HAZARDS], ReportMoment.AFTERNOON)).toBe('Te faltó contar qué riesgos viste.')
    expect(missingLine([SafetyPoint.INCIDENTS], ReportMoment.AFTERNOON)).toBe('Te faltó contar si hubo incidentes.')
    expect(missingLine([SafetyPoint.PENDING], ReportMoment.MORNING)).toBe('Te faltó contar qué falta corregir y quién.')
    expect(missingLine([StorePoint.RUNNING_LOW], ReportMoment.AFTERNOON)).toBe('Te faltó contar qué está por agotarse.')
    expect(missingLine([SafetyPoint.TALK, SafetyPoint.HAZARDS], ReportMoment.MORNING)).toBe(
      'Te faltó contar 2 cosas. Graba otro audio o envía así.',
    )
  })

  it('a pending item of safety is not a supply: for a resident it would be what stops the work', () => {
    expect(pointOfBlocker(VarianceReason.SAFETY_WORK)).toBe(ChecklistItem.BLOCKERS)
  })

  it('the store\'s notes have their own markers, apart from what a resident says arrived', () => {
    expect(NoteMarker.MOVED).toBe('Movimiento:')
    expect(NoteMarker.RUNNING_LOW).toBe('Por agotarse:')
    expect(NoteMarker.EXPECTED).toBe('Llega:')
  })
})

describe('what an SST saw, and what each review may close', () => {
  it('missing protection or a missing permit is «protection and permits»; an unsafe condition or act, a hazard', () => {
    expect(pointOfObservation(SafetyObservationKind.MISSING_PPE)).toBe(SafetyPoint.PROTECTION)
    expect(pointOfObservation(SafetyObservationKind.MISSING_PERMIT)).toBe(SafetyPoint.PROTECTION)
    expect(pointOfObservation(SafetyObservationKind.UNSAFE_CONDITION)).toBe(SafetyPoint.HAZARDS)
    expect(pointOfObservation(SafetyObservationKind.UNSAFE_ACT)).toBe(SafetyPoint.HAZARDS)
  })

  it('the same table the database keeps (`report_may_open`, `report_may_close`, access check 147)', () => {
    const allowed = (pick: (type: ReportType) => readonly VarianceReason[]) =>
      Object.values(ReportType).flatMap((type) => pick(type).map((reason) => `${type}:${reason}`)).toSorted()
    const site = Object.values(VarianceReason)
      .filter((reason) => reason !== VarianceReason.SAFETY_WORK)
      .map((reason) => `${ReportType.SITE}:${reason}`)
    expect(allowed(reasonsOpenedBy)).toEqual(
      [...site, `${ReportType.SAFETY}:${VarianceReason.SAFETY_WORK}`, `${ReportType.STORE}:${VarianceReason.SECURITY}`].toSorted(),
    )
    expect(allowed(reasonsClosedBy)).toEqual([...site, `${ReportType.SAFETY}:${VarianceReason.SAFETY_WORK}`].toSorted())
  })

  it('a note says a marker only where it starts a sentence', () => {
    expect(notesSay('Seguridad: casi accidente con la retro.', NoteMarker.SAFETY)).toBe(true)
    expect(notesSay('Todo bien. Seguridad: un corte leve', NoteMarker.SAFETY)).toBe(true)
    expect(notesSay('Habló de seguridad: nada más', NoteMarker.SAFETY)).toBe(false)
    expect(notesSay(null, NoteMarker.SAFETY)).toBe(false)
  })

  it('a site review closes the site\'s blockers, an SST\'s its pending items, a store\'s none', () => {
    expect(reasonsClosedBy(ReportType.SITE)).not.toContain(VarianceReason.SAFETY_WORK)
    expect(reasonsClosedBy(ReportType.SITE)).toHaveLength(Object.values(VarianceReason).length - 1)
    expect(reasonsClosedBy(ReportType.SAFETY)).toEqual([VarianceReason.SAFETY_WORK])
    expect(reasonsClosedBy(ReportType.STORE)).toEqual([])
  })
})

describe('reportTypeOf: whose report it is, by the role (as the database stamps it)', () => {
  it('the SST\'s is the safety report and the storekeeper\'s the store\'s', () => {
    expect(reportTypeOf(UserRole.SAFETY_OFFICER)).toBe(ReportType.SAFETY)
    expect(reportTypeOf(UserRole.STOREKEEPER)).toBe(ReportType.STORE)
  })

  it('anyone else\'s is the site\'s: a resident, a leader, an admin, an unknown role or none', () => {
    for (const role of [UserRole.RESIDENT, UserRole.REGIONAL_LEADER, UserRole.ADMIN, 'inventado', '', null, undefined]) {
      expect(reportTypeOf(role)).toBe(ReportType.SITE)
    }
  })
})

describe('ownBlockers: what a report keeps of the blockers it lists', () => {
  const blocker = (id: string, category: VarianceReason) => ({
    id,
    description: 'algo',
    category,
    owner: null,
    dueDate: null,
  })
  const open = [
    { id: 'obra', category: VarianceReason.MATERIALS },
    { id: 'sst', category: VarianceReason.SAFETY_WORK },
  ]

  it("a site report keeps the site's and leaves out the SST's, counted", () => {
    const listed = {
      newBlockers: [blocker('n1', VarianceReason.SAFETY_WORK), blocker('n2', VarianceReason.WEATHER)],
      closedBlockerIds: ['obra', 'sst', 'otra'],
    }
    expect(ownBlockers(ReportType.SITE, listed, open)).toEqual({
      newBlockers: [blocker('n2', VarianceReason.WEATHER)],
      closedBlockerIds: ['obra', 'otra'],
      leftOutNew: 1,
      leftOutClosed: ['sst'],
    })
  })

  it("a store report closes nothing and opens only public order; an SST's only her own", () => {
    const store = { newBlockers: [blocker('n1', VarianceReason.SECURITY)], closedBlockerIds: ['obra'] }
    expect(ownBlockers(ReportType.STORE, store, open)).toMatchObject({
      newBlockers: [blocker('n1', VarianceReason.SECURITY)],
      closedBlockerIds: [],
      leftOutClosed: ['obra'],
    })
    expect(ownBlockers(ReportType.SAFETY, { newBlockers: [], closedBlockerIds: ['obra', 'sst'] }, open)).toMatchObject({
      closedBlockerIds: ['sst'],
      leftOutClosed: ['obra'],
    })
  })
})
