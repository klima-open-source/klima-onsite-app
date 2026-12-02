/**
 * The words of a visit's report, as the farm's Discord thread and the office read them. Spanish, as
 * said in the field; nothing here names a place.
 */
import { EquipmentMove, FindingKind, VisitMotive } from '~/features/visits/extraction'

export const VISIT_MOTIVE_LABELS: Record<VisitMotive, string> = {
  [VisitMotive.PREVENTIVE]: 'Preventivo',
  [VisitMotive.CORRECTIVE]: 'Correctivo',
  [VisitMotive.EMERGENCY]: 'Emergencia',
  [VisitMotive.INSPECTION]: 'Inspección',
  [VisitMotive.CLEANING]: 'Limpieza',
  [VisitMotive.OTHER]: 'Otro',
}

export const FINDING_KIND_LABELS: Record<FindingKind, string> = {
  [FindingKind.DAMAGE]: 'Daño',
  [FindingKind.MISSING]: 'Faltante',
  [FindingKind.THEFT]: 'Robo',
  [FindingKind.VANDALISM]: 'Vandalismo',
  [FindingKind.OTHER]: 'Novedad',
}

export const EQUIPMENT_MOVE_LABELS: Record<EquipmentMove, string> = {
  [EquipmentMove.REMOVED]: 'Retiró',
  [EquipmentMove.INSTALLED]: 'Instaló',
  [EquipmentMove.MOVED]: 'Trasladó',
}
