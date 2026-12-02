/**
 * «Jornada»: its card on the home and its screen (identidad H9, UX §3.7).
 * Exact where the documents give the words — «Llevas … desde tu entrada.»,
 * «Tu jornada de hoy: ….», «Tiempo extra estimado: ….», «Lo aprueba tu
 * líder.», «Tiempo extra estimado este mes», «Con las marcas de este
 * teléfono.»; PROPUESTOS the rest. Every overtime figure says «estimado».
 */
import { DayStatus } from '../../day/month-overtime';

export const JORNADA_TEXTS = {
  title: 'Jornada',
  entry: 'Entrada',
  exit: 'Salida',
  pending: 'Pendiente',
  markEntry: 'MARCAR ENTRADA',
  markExit: 'MARCAR SALIDA',
  mark: 'MARCAR',
  running: (duration: string) => `Llevas ${duration} desde tu entrada.`,
  closed: (duration: string) => `Tu jornada de hoy: ${duration}.`,
  extra: (duration: string) => `Tiempo extra estimado: ${duration}.`,
  approves: 'Lo aprueba tu líder.',
  week: 'Esta semana',
  monthExtra: 'Tiempo extra estimado este mes',
  fromThisPhone: 'Con las marcas de este teléfono.',
  /** The card, from the prototype: «Entrada 7:02 a. m. · llevas 5 h 10 min». */
  cardEntry: (time: string) => `Entrada ${time}`,
  cardRunning: (duration: string) => `llevas ${duration}`,
  cardExit: (time: string) => `salida ${time}`,
  cardExitOnly: (time: string) => `Salida ${time}`,
  /** «Mi registro»'s one number (identidad §R.4.1), named as the estimate it is. */
  recordExtra: (month: string, duration: string) =>
    `Tiempo extra estimado en ${month}: ${duration}`,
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
} as const;
