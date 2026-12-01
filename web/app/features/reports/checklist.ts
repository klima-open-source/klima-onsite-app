/**
 * What the resident is reminded to cover when speaking a report. The list is the
 * screen's prompt and the extraction's checklist at once, so what is asked and
 * what is listened for cannot drift apart. It is the same at any hour: the
 * moment of the day changes what the resident says, not what the office asks.
 */
export enum ChecklistItem {
  WORK = 'trabajo',
  ISSUES = 'problemas_logros',
  ATTENDANCE = 'asistencia',
  OVERTIME = 'horas_extra',
}

/** The four points, in the order the office reads them. */
export const CHECKLIST: readonly ChecklistItem[] = [
  ChecklistItem.WORK,
  ChecklistItem.ISSUES,
  ChecklistItem.ATTENDANCE,
  ChecklistItem.OVERTIME,
]

export const CHECKLIST_LABELS: Record<ChecklistItem, string> = {
  [ChecklistItem.WORK]: 'Qué van a hacer y qué hicieron',
  [ChecklistItem.ISSUES]: 'Problemas y logros',
  [ChecklistItem.ATTENDANCE]: 'Quién vino y quién faltó',
  [ChecklistItem.OVERTIME]: 'Horas extra',
}
