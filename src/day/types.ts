export enum MarkKind {
  ENTRADA = 'entrada',
  SALIDA = 'salida',
}

/** A mark as the rest of the app sees it: no place, no photo, no cédula, no coordinates. */
export interface DayMark {
  kind: MarkKind;
  /** Bogotá wall time, `YYYY-MM-DDTHH:MM:SS-05:00`, from registros_asistencia.fecha + hora. */
  at: string;
  sent: boolean;
}
