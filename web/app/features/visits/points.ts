/**
 * What a technician is reminded to cover when reporting a visit. The list is the screen's
 * prompt and the extraction's checklist at once, so what is asked and what is listened for
 * cannot drift apart. The values are the database's `om_visit_point` labels.
 */
export enum VisitPoint {
  MOTIVE = 'motivo',
  WORK = 'trabajo',
  FINDINGS = 'novedades',
  EQUIPMENT = 'equipos',
  PEOPLE = 'personas',
}

/** The five points, in the order they are asked. */
export const VISIT_POINTS: readonly VisitPoint[] = [
  VisitPoint.MOTIVE,
  VisitPoint.WORK,
  VisitPoint.FINDINGS,
  VisitPoint.EQUIPMENT,
  VisitPoint.PEOPLE,
]

export const VISIT_POINT_LABELS: Record<VisitPoint, string> = {
  [VisitPoint.MOTIVE]: 'A qué viniste',
  [VisitPoint.WORK]: 'Qué hiciste',
  [VisitPoint.FINDINGS]: 'Qué encontraste: daños o faltantes',
  [VisitPoint.EQUIPMENT]: 'Equipos o materiales que sacaste o pusiste',
  [VisitPoint.PEOPLE]: 'Quién más estaba',
}
