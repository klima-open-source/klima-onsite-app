import { describe, expect, it } from 'vitest'
import {
  CHECKLIST,
  CHECKLIST_TITLES,
  checklistHelp,
  checklistLabel,
  ChecklistItem,
  missingLine,
  NoteMarker,
  pointOfBlocker,
} from '~/features/reports/checklist'
import { ReportMoment, VarianceReason } from '~/features/reports/types'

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
