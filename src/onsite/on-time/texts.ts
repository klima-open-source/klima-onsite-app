/**
 * «Reportes a tiempo» (identidad §R.5): the person's own count of the month,
 * on the «Mi registro» card and screen. The owner's ruling: a count of the
 * month, never a streak that starts over; no points, no prizes, nobody else's
 * number. PROPUESTOS, after the ruling's own words.
 */
export const ON_TIME_TEXTS = {
  /** «Reportes a tiempo en diciembre: 38 de 40.» */
  line: (month: string, onTime: number, expected: number) =>
    `Reportes a tiempo en ${month}: ${onTime} de ${expected}.`,
  /** How it is counted: by the hour it was recorded, so what waited for signal still counts. */
  howCounted: 'Cuenta la hora en que grabaste, aunque se haya enviado después.',
} as const;
