/** PROPUESTOS (decisión 19 del spec): se aprueban sin frenar. */
export const ENTRY_TEXTS = {
  title: 'Klima Onsite',
  tagline: 'Asistencia y reportes de obra, con o sin señal.',
  attendanceCardTitle: 'Marca tu entrada y tu salida',
  attendanceCardBody: 'Dos segundos, con tu cara. Funciona sin internet.',
  attendanceTitle: 'MARCAR ASISTENCIA',
  attendanceSubtitle: 'Con tu cara, sin cuenta',
  accountTitle: 'Soy residente, almacenista o SST: entrar a reportar',
  maker: 'Una app de Solé',
} as const;

export const STRIP_TEXTS = {
  signIn: '¿Residente u oficina? Entra con tu cuenta',
  backToHome: 'Volver al inicio',
  backToBoard: 'Volver al tablero',
} as const;

/** Development builds only. */
export const DIAGNOSTICS_TEXTS = {
  title: 'Diagnóstico',
  back: 'Volver',
  gallery: 'Galería de pantallas',
  galleryDetail: 'Pantallas con datos de prueba',
  pass: 'OK',
  fail: 'FALLA',
} as const;
