/**
 * «Lo que pediste», inside «Avisos» (identidad H10, §R.4.1): what the person
 * asked for in her reports and what became of it — «abierto» or «resuelto
 * por {nombre}», the two states v1 has. PROPUESTOS, after the document's own
 * words; no «En revisión» nor an office answer (v1.1, with F5).
 */
export const REQUESTS_TEXTS = {
  title: 'Lo que pediste',
  open: (day: string) => `Abierto desde el ${day}`,
  closedBy: (day: string, name: string) => `Resuelto el ${day} por ${name}`,
  closed: (day: string) => `Resuelto el ${day}`,
  /** The card: the newest request resolved since the person last looked. */
  resolved: (description: string) => `Resuelto: ${description}`,
  /** The card's count, for a screen reader. */
  newCount: (count: number) => (count === 1 ? '1 nuevo' : `${count} nuevos`),
  /** The last copy, when the server could not be asked: «Copia del 2 de diciembre, 10:20 a. m.». */
  copyFrom: (day: string, time: string) => `Copia del ${day}, ${time}`,
  updatesWithSignal: 'Se actualiza cuando haya señal.',
  looking: 'Buscando lo que pediste…',
  noCopyYet: 'Se ve cuando haya señal.',
  none: 'Cuando pidas algo en un reporte, aquí ves en qué va.',
} as const;
