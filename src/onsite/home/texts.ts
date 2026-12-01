/** Texts of the sign-in, «Usa la web», the update and the states of Klima's first room. PROPUESTOS unless marked copied. */
export const SIGN_IN_TEXTS = {
  title: 'Entrar',
  email: 'Correo',
  password: 'Contraseña',
  submit: 'ENTRAR',
  show: 'Mostrar',
  hide: 'Ocultar',
  forgot:
    '¿Olvidaste tu contraseña? Pídele a tu coordinador que la restablezca.',
  back: 'Volver',
} as const;

/** Copied exact from Klima (`texts-parity` compares them with their source under `web/`). */
export const COPIED_TEXTS = {
  appName: 'Klima Onsite',
  badCredentials: 'Correo o contraseña incorrectos.',
  network: 'Sin conexión. Revisa la señal e intenta de nuevo.',
  sessionEnded: 'Tu sesión se cerró. Entra otra vez para enviar.',
} as const;

export const USE_WEB_TEXTS = {
  title: 'Por ahora, reporta en la web',
  body: 'Tu reporte sigue en Klima Onsite en el navegador.',
  open: 'ABRIR EN EL NAVEGADOR',
  openFailed: 'No pudimos abrir el navegador. Intenta de nuevo.',
} as const;

export const UPDATE_TEXTS = {
  title: 'Actualiza Klima Onsite',
  body: 'Hay una versión nueva. Lo que ya grabaste se sigue enviando.',
  update: 'ACTUALIZAR',
  notNow: 'Ahora no',
  band: 'Hay una versión nueva de Klima Onsite.',
  bandAction: 'Actualizar',
} as const;

export const SESSION_TEXTS = {
  noAccess: 'No tienes acceso.',
  signOut: 'Cerrar sesión',
  signingOut: 'Cerrando sesión…',
  markAttendance: 'Marcar asistencia',
  expiredTitle: 'Entra otra vez',
  signInAction: 'Entrar',
  restoringTitle: 'Abriendo tu sesión…',
  restoringHint: 'Puedes marcar tu asistencia mientras tanto.',
  restoringSlow: '¿Tarda mucho?',
  otherAccount: 'Entrar con otra cuenta',
  menu: 'Menú',
} as const;
