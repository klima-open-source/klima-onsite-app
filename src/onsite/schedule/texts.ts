/**
 * The words of «Cómo va la obra»: plain and short. They describe the obra against its plan, never the person who
 * works on it; the number goes small, after the words.
 */
export const SCHEDULE_TEXTS = {
  title: 'Cómo va la obra',
  /** The card while the first answer has not come. */
  loading: 'Un momento…',
  /** No schedule for this obra yet. */
  empty: 'Todavía no hay cronograma de esta obra.',
  /** `Hincado: va adelante` */
  milestoneLine: (name: string, status: string) => `${name}: ${status}`,
  ahead: 'va adelante',
  onTrack: 'al día',
  behind: 'va atrás',
  noPlan: 'sin plan para comparar',
  /** `Avance de la obra: 61 %`, only when no milestone can be compared. */
  overall: (percent: string) => `Avance de la obra: ${percent}`,
  /** `En marcha: Cimentaciones (39 %)`: the activity that is moving. */
  moving: (name: string, percent: string) => `En marcha: ${name} (${percent})`,
  /** `Llega: Paneles, 4 de diciembre`: the next supply with a date. */
  movingLabel: (name: string) => `En marcha: ${name}`,
  arrivesLabel: (name: string) => `Llega: ${name}`,
  overallLabel: 'Avance de la obra',
  /** `17 de diciembre de 2027`: the year only when it is not the current one. */
  withYear: (day: string, year: string) => `${day} de ${year}`,
  /** A supply, in words: `En zona franca · llega el 17 de diciembre`. */
  arrivesOn: (day: string) => `llega el ${day}`,
  /** The date is already past; the text does not say whether it came. */
  arrivalWas: (day: string) => `llegada el ${day}`,
  partsJoin: ' · ',
  arrives: (name: string, day: string) => `Llega: ${name}, ${day}`,
  plannedEnd: (day: string) => `Fin planeado: ${day}`,
  projectedEnd: (day: string) => `Fin proyectado: ${day}`,
  operation: (day: string) => `Operación estimada: ${day}`,
  construction: 'Construcción',
  arriving: 'Lo que viene llegando',
  activityDone: 'Listo',
  today: 'Datos de hoy',
  yesterday: 'Datos de ayer',
  /** `Datos del 30 de noviembre` */
  on: (day: string) => `Datos del ${day}`,
  /** Older than three days, said plainly: `Sin actualizar desde el 28 de noviembre` */
  staleSince: (day: string) => `Sin actualizar desde el ${day}`,
  savedOnPhone: 'Guardado en el teléfono. Se actualiza cuando haya señal.',
  back: 'Volver',
  /** The screen's header over its milestones. */
  milestones: 'Por etapa',
  done: (percent: string) => `Hecho ${percent}`,
  expected: (percent: string) => `Esperado ${percent}`,
  /** Read by a screen reader instead of the bar. */
  barLabel: (name: string, done: string, expected: string) =>
    `${name}. ${done}. ${expected}.`,
} as const;
