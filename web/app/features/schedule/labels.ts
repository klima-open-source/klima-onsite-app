import { ScheduleAlertKind } from '~/features/schedule/types'

/** Shown as the summary at the top of the page, in this order. */
export const ALERT_KIND_LABELS: Record<ScheduleAlertKind, string> = {
  [ScheduleAlertKind.NO_RESIDENT]: 'En construcción sin residente',
  [ScheduleAlertKind.STALE_REPORTS]: 'Sin reportes recientes',
  [ScheduleAlertKind.SUPPLY_OVERDUE]: 'Suministros atrasados',
  [ScheduleAlertKind.MILESTONE_BEHIND]: 'Hitos atrasados',
  [ScheduleAlertKind.CONTRACT_DELAY]: 'Retraso frente al contrato',
  [ScheduleAlertKind.STATE_MISMATCH]: 'Estado distinto en Solarverso',
  [ScheduleAlertKind.NOT_LINKED]: 'Sin enlace a Solarverso',
}

export const ALERT_KIND_COLORS: Record<ScheduleAlertKind, string> = {
  [ScheduleAlertKind.NO_RESIDENT]: 'destructive',
  [ScheduleAlertKind.STALE_REPORTS]: 'destructive',
  [ScheduleAlertKind.SUPPLY_OVERDUE]: 'warning',
  [ScheduleAlertKind.MILESTONE_BEHIND]: 'warning',
  [ScheduleAlertKind.CONTRACT_DELAY]: 'warning',
  [ScheduleAlertKind.STATE_MISMATCH]: 'information',
  [ScheduleAlertKind.NOT_LINKED]: 'default',
}
