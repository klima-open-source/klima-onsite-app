import { describe, expect, it } from 'vitest'
import { CHECKLIST, CHECKLIST_LABELS, ChecklistItem } from '~/features/reports/checklist'

describe('CHECKLIST', () => {
  it('the same four points, whatever the hour', () => {
    expect(CHECKLIST).toHaveLength(4)
    expect(CHECKLIST.map((item) => CHECKLIST_LABELS[item])).toEqual([
      'Qué van a hacer y qué hicieron',
      'Problemas y logros',
      'Quién vino y quién faltó',
      'Horas extra',
    ])
    expect(Object.values(ChecklistItem).sort()).toEqual([...CHECKLIST].sort())
  })
})
