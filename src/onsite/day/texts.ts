/**
 * «Jornada»: its card on the home and its screen (identidad H9, UX §3.7).
 * Exact where the documents give the words — «Tiempo extra estimado: ….»,
 * «Lo aprueba tu líder.», «Con las marcas de este teléfono.»; PROPUESTOS the
 * rest. Every overtime figure says «estimado», and every hour says whose: the
 * attendance's current profile may not be the signed-in person, so UX §3.7's
 * «Llevas … desde tu entrada.» and «Tu jornada de hoy: ….» name the profile
 * here instead of speaking to the reader.
 */
import { DayStatus } from '../../day/month-overtime';

export const JORNADA_TEXTS = {
  title: 'Jornada',
  /** Whose hours: «Jornada de Juan Pérez». */
  titleOf: (name: string) => `Jornada de ${name}`,
  entry: 'Entrada',
  exit: 'Salida',
  pending: 'Pendiente',
  /** What a pending registry card's chip says when pressing it opens the marks. */
  markChip: 'Marcar',
  markEntry: 'MARCAR ENTRADA',
  markExit: 'MARCAR SALIDA',
  mark: 'MARCAR',
  /** No face on this phone yet: the button opens attendance, whose first screen starts the enrolment. */
  enroll: 'INSCRIBIR MI CARA',
  enrollHint: 'Para marcar tu entrada y tu salida',
  running: (name: string, duration: string) =>
    `${name} lleva ${duration} desde su entrada.`,
  closed: (name: string, duration: string) =>
    `Jornada de hoy de ${name}: ${duration}.`,
  extra: (duration: string) => `Tiempo extra estimado: ${duration}.`,
  approves: 'Lo aprueba tu líder.',
  week: 'Esta semana',
  /** «Tiempo extra estimado de Juan Pérez en diciembre». */
  monthExtraOf: (name: string, month: string) =>
    `Tiempo extra estimado de ${name} en ${month}`,
  fromThisPhone: 'Con las marcas de este teléfono.',
  /** What the estimate leaves out (it does not over-promise). */
  notCounted: 'No cuenta turnos que terminan al día siguiente ni festivos.',
  /** The card, from the prototype, in the third person of its title («Jornada de …»): «Entrada 7:02 a. m. · lleva 5 h 10 min». */
  cardEntry: (time: string) => `Entrada ${time}`,
  cardRunning: (duration: string) => `lleva ${duration}`,
  cardExit: (time: string) => `salida ${time}`,
  cardExitOnly: (time: string) => `Salida ${time}`,
  /** «Mi registro»'s one number (identidad §R.4.1): whose, and named as the estimate it is. */
  recordExtra: (name: string, month: string, duration: string) =>
    `Tiempo extra estimado de ${name} en ${month}: ${duration}.`,
  /** Monday first, as the week strip runs. */
  weekdays: [
    'lunes',
    'martes',
    'miércoles',
    'jueves',
    'viernes',
    'sábado',
    'domingo',
  ],
  weekdayInitials: ['L', 'M', 'M', 'J', 'V', 'S', 'D'],
  months: [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ],
  /** «Miércoles 2 de diciembre». */
  date: (weekday: string, day: number, month: string) =>
    `${weekday} ${day} de ${month}`,
  /** A day of the strip, for a screen reader: «lunes: entrada y salida». */
  dayOfWeek: (weekday: string, state: string) => `${weekday}: ${state}`,
  dayStates: {
    [DayStatus.COMPLETE]: 'entrada y salida',
    [DayStatus.PARTIAL]: 'sin completar',
    [DayStatus.NONE]: 'sin marcas',
  },
  /** The strip's marks, as the document draws them: ✓ entry and exit, ● started, ○ nothing. */
  dayGlyphs: {
    [DayStatus.COMPLETE]: '✓',
    [DayStatus.PARTIAL]: '●',
    [DayStatus.NONE]: '○',
  },
  /** One mark of the strip's legend: «✓ entrada y salida». */
  legendItem: (glyph: string, state: string) => `${glyph} ${state}`,
  legendSeparator: ' · ',
} as const;
