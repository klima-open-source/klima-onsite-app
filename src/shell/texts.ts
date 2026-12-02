/** PROPUESTOS (decisión 19 del spec): se aprueban sin frenar. */
export const ENTRY_TEXTS = {
  title: 'Klima Onsite',
  tagline: 'Asistencia y reportes de obra, con o sin señal.',
  attendanceCardTitle: 'Marca tu entrada y tu salida',
  attendanceCardBody: 'Dos segundos, con tu cara. Funciona sin internet.',
  attendanceTitle: 'MARCAR ASISTENCIA',
  attendanceSubtitle: 'Con tu cara, sin cuenta',
  accountTitle: 'Soy residente, almacenista o SST',
  accountSubtitle: 'Activar mi cuenta',
  officeTitle: 'Soy de la oficina',
  maker: 'Una app de Solé',
} as const;

export const STRIP_TEXTS = {
  activate: '¿Reportas en obra? Activa tu cuenta',
  backToHome: 'Volver al inicio',
  backToBoard: 'Volver al tablero',
  backToAccount: 'Volver a tu cuenta',
} as const;

/** Development builds only. */
export const DIAGNOSTICS_TEXTS = {
  title: 'Diagnóstico',
  back: 'Volver',
  pass: 'OK',
  fail: 'FALLA',
} as const;

/** Identidad §1.6 (enm. T4.8): once, to a phone where people already marked attendance under the old name. */
export const RENAME_TEXTS = {
  title: 'Solé Face ID ahora se llama Klima Onsite',
  body: 'Marcas igual que siempre: con tu cara.',
  data: 'Tus datos siguen en este teléfono.',
  ok: 'ENTENDIDO',
} as const;
