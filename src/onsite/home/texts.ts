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

/** One of the five things a report tells, as the guide shows it: «1 · Qué se logró — Desde el último reporte…». */
export interface GuidePoint {
  title: string;
  detail: string;
}

/**
 * The five points of a report (identidad §3.2), in the order the office reads
 * them. Exact copy approved by the owner; later they come from shared code.
 */
export const GUIDE_POINTS: readonly GuidePoint[] = [
  { title: 'Qué se logró', detail: 'Desde el último reporte, con cantidades.' },
  { title: 'Qué sigue', detail: 'Las próximas 4 o 5 horas.' },
  { title: 'Personal', detail: 'Si está completo, y quién falta.' },
  { title: 'Materiales y equipos', detail: 'Qué falta y qué llegó.' },
  {
    title: 'Qué los frena',
    detail: 'Bloqueos y cualquier tema de seguridad.',
  },
];

/** In the closing report of the day, «Qué sigue» is tomorrow's plan. */
export const GUIDE_NEXT_AT_CLOSING = 'El plan de mañana.';

/** Copied exact from Klima (`texts-parity` compares them with their source under `web/`). */
export const CASA_COPIED_TEXTS = {
  /** `report-screen.ts` (`leaveBlockReason`). */
  finishRecording: 'Termina la grabación antes de salir.',
  /** `TodayList.vue`: the report just sent. */
  sent: 'Enviado',
  sending: 'Enviando…',
  waiting: 'Guardado. Se envía solo cuando haya señal.',
  /** `report-screen.ts` (`leaveBlockReason`): leaving while the audio is being saved. */
  waitForAudio: 'Espera a que se guarde el audio antes de salir.',
  /** `RecordButton.vue`: the microphone opening, and a recording being closed. */
  openingMicrophone: 'Abriendo el micrófono…',
  savingAudio: 'Guardando el audio…',
  /** `ReportScreen.vue`: the band and the capture the phone could not keep. */
  reportFailed: 'Un reporte no se pudo enviar.',
  sendNow: 'Enviar ahora',
  see: 'Ver',
  retry: 'Reintentar',
  discardAudio: 'Descartar audio',
  keepIt: 'No, quedármelo',
  yesDiscard: 'Sí, descartar',
} as const;

/** The reporter's home and the screens it opens. PROPUESTOS. */
export const CASA_TEXTS = {
  audio: 'AUDIO',
  photo: 'FOTO',
  send: 'ENVIAR',
  back: 'Volver',
  recording: 'Grabando',
  stopHint: 'Toca para parar',
  tell: 'Cuenta',
  keptWhileTalking: 'Se guarda en el teléfono mientras hablas.',
  guideTitle: 'Qué contar',
  guideLine: 'Logrado · Sigue · Personal · Materiales · Frenos',
  jornadaTitle: 'Jornada',
  jornadaNeutral: 'Marca tu entrada y tu salida',
  marksWaiting: (count: number) =>
    count === 1 ? '1 marca por enviar' : `${count} marcas por enviar`,
  avisosTitle: 'Avisos',
  allSent: 'Todo enviado',
  reportsKept: (count: number) =>
    count === 1
      ? '1 reporte guardado. Sale solo cuando haya señal.'
      : `${count} reportes guardados. Salen solos cuando haya señal.`,
  pendingTitle: 'Por enviar',
  othersTitle: 'De otra cuenta',
  othersWaiting: (count: number) =>
    count === 1
      ? '1 reporte de otra persona espera en este teléfono. Sale cuando ella entre.'
      : `${count} reportes de otras personas esperan en este teléfono. Salen cuando ellas entren.`,
  recordTitle: 'Mi registro',
  recordLine: 'Tus reportes y lo que registra la app',
  sentTo: (project: string) => `a ${project}`,
  stillHereAudio: (clock: string) => `Tu audio de ${clock} sigue aquí.`,
  stillHerePhoto: 'Tu foto sigue aquí.',
  discardPhoto: 'Descartar foto',
  confirmDiscardAudio: (clock: string) =>
    `¿Descartar el audio de ${clock}? No se puede recuperar.`,
  confirmDiscardPhoto: '¿Descartar la foto? No se puede recuperar.',
  /** «Descartar» found the capture already in the report: nothing was deleted. */
  alreadyKept: 'Ya estaba guardado en el reporte.',
  discardFailed: 'No se pudo descartar. Intenta de nuevo.',
} as const;

/** «Qué registra la app» (identidad R.6.4), exact copy approved by the owner. */
export const WHAT_WE_RECORD_TEXTS = {
  title: 'Qué registra la app',
  subtitle: 'Sin letra menuda',
  yesTitle: 'Sí registra',
  yes: [
    'Tu entrada y tu salida',
    'Los reportes que envías',
    'Cuándo entras o sales de una minigranja de la empresa',
  ],
  noTitle: 'No registra',
  no: [
    'Dónde estás fuera de las minigranjas',
    'Tus recorridos',
    'Tus fotos, contactos o mensajes',
    'Tu rostro: no sale del teléfono',
  ],
  whyTitle: 'Para qué',
  why: 'Para recordarte marcar, contar bien tus horas y por la seguridad de las instalaciones.',
} as const;

/** «Mi registro» and «Mi cuenta». PROPUESTOS. */
export const MY_RECORD_TEXTS = {
  title: 'Mi registro',
  whatWeRecord: 'Qué registra la app',
  account: 'Mi cuenta',
  accountTitle: 'Mi cuenta',
  diagnostics: 'Diagnóstico',
  version: (version: string) => `Klima Onsite ${version} · Una app de Solé`,
} as const;
