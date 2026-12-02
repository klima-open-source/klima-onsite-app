import { SkipReason } from '~/features/reports/outbox'
import {
  MediaKind,
  ReportMoment,
  ReportType,
  SafetyObservationKind,
  SiteStatus,
  VarianceReason,
} from '~/features/reports/types'

export const REPORT_MOMENT_LABELS: Record<ReportMoment, string> = {
  [ReportMoment.MORNING]: 'Mañana',
  [ReportMoment.MIDDAY]: 'Mediodía',
  [ReportMoment.AFTERNOON]: 'Tarde',
}

/** A report of each moment, as a sentence names it: «tu reporte de la mañana». */
export const REPORT_MOMENT_NAMES: Record<ReportMoment, string> = {
  [ReportMoment.MORNING]: 'reporte de la mañana',
  [ReportMoment.MIDDAY]: 'reporte del mediodía',
  [ReportMoment.AFTERNOON]: 'reporte de la tarde',
}

export const SITE_STATUS_LABELS: Record<SiteStatus, string> = {
  [SiteStatus.ON_SITE]: 'En obra',
  [SiteStatus.OFF_SITE]: 'Fuera de obra',
  [SiteStatus.UNKNOWN]: 'Sin ubicación',
}

export const VARIANCE_REASON_LABELS: Record<VarianceReason, string> = {
  [VarianceReason.WEATHER]: 'Clima',
  [VarianceReason.MATERIALS]: 'Materiales o suministros',
  [VarianceReason.STAFF]: 'Falta de personal',
  [VarianceReason.EQUIPMENT]: 'Maquinaria o equipos',
  [VarianceReason.PAYMENTS]: 'Pagos pendientes',
  [VarianceReason.DESIGN]: 'Diseño o ingeniería',
  [VarianceReason.PERMITS]: 'Permisos o trámites',
  [VarianceReason.SECURITY]: 'Seguridad u orden público',
  [VarianceReason.LAND]: 'Predio o comunidad',
  [VarianceReason.OTHER]: 'Otro',
  [VarianceReason.SAFETY_WORK]: 'Seguridad y salud en el trabajo',
}

/** A reason as the Discord message names it after a problem: «Falta cable (materiales)». */
export const VARIANCE_REASON_SHORT_LABELS: Record<VarianceReason, string> = {
  [VarianceReason.WEATHER]: 'clima',
  [VarianceReason.MATERIALS]: 'materiales',
  [VarianceReason.STAFF]: 'personal',
  [VarianceReason.EQUIPMENT]: 'maquinaria',
  [VarianceReason.PAYMENTS]: 'pagos',
  [VarianceReason.DESIGN]: 'diseño',
  [VarianceReason.PERMITS]: 'trámites',
  [VarianceReason.SECURITY]: 'seguridad',
  [VarianceReason.LAND]: 'predio',
  [VarianceReason.OTHER]: 'otro',
  [VarianceReason.SAFETY_WORK]: 'SST',
}

/** What the day's message calls a report that is not the site's: «🦺 Seguridad», «📦 Almacén». */
export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  [ReportType.SITE]: 'Obra',
  [ReportType.SAFETY]: 'Seguridad',
  [ReportType.STORE]: 'Almacén',
}

/** A safety observation as the day's message names it after what was seen: «… (sin EPP)». */
export const SAFETY_OBSERVATION_LABELS: Record<SafetyObservationKind, string> = {
  [SafetyObservationKind.UNSAFE_CONDITION]: 'condición insegura',
  [SafetyObservationKind.UNSAFE_ACT]: 'acto inseguro',
  [SafetyObservationKind.MISSING_PPE]: 'sin EPP',
  [SafetyObservationKind.MISSING_PERMIT]: 'sin permiso',
}

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  [MediaKind.PHOTO]: 'Foto',
  [MediaKind.AUDIO]: 'Nota de voz',
}

/** Why a file was left out, to finish the notice about a photo that did not go. */
export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  [SkipReason.TOO_LARGE]: 'era demasiado grande',
  [SkipReason.UNSUPPORTED]: 'su tipo no se admite',
  [SkipReason.REFUSED]: 'el servidor no lo aceptó',
  [SkipReason.MISSING]: 'ya no estaba en este teléfono',
}
