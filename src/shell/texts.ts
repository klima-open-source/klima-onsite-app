/** PROPUESTOS (decisión 19 del spec): se aprueban sin frenar. */
export const ENTRY_TEXTS = {
  title: 'Klima Onsite',
  tagline: 'Asistencia y reportes de obra, con o sin señal.',
  attendanceTitle: 'MARCAR ASISTENCIA',
  attendanceSubtitle: 'Con tu cara, sin cuenta',
  accountTitle: 'ENTRAR CON MI CUENTA',
  accountSubtitle: 'Residentes y oficina',
  maker: 'Una app de Solé',
} as const;

export const STRIP_TEXTS = {
  signIn: '¿Residente u oficina? Entra con tu cuenta',
  backToHoy: 'Volver a Hoy',
  backToBoard: 'Volver al tablero',
} as const;

/** Development builds only. */
export const DIAGNOSTICS_TEXTS = {
  title: 'Diagnóstico',
  back: 'Volver',
  pass: 'OK',
  fail: 'FALLA',
} as const;
