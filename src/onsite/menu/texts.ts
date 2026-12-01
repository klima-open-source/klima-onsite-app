/** Menu texts. PROPUESTOS, except the ones copied exact from `FieldMenu.vue` (see `texts-parity`). */
export const MENU_TEXTS = {
  title: 'Menú',
  myAttendance: 'Mi asistencia',
  profileOf: (name: string) => `Perfil: ${name}`,
  enrollFace: 'Inscribe tu cara para marcar',
  change: 'Cambiar',
  otherAttendance: 'Asistencia de otra persona',
  otherAttendanceDetail: 'Con su cara, en este teléfono',
  notices: 'Avisos de la oficina',
  ranking: 'Ranking de la semana',
  board: 'Tablero',
  sendNotices: 'Enviar avisos',
  signOut: 'Cerrar sesión',
  inBrowser: 'Abrir en el navegador',
} as const;
