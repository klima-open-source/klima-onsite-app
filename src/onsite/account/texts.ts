/** The words of «Activar mi cuenta» and of the account's waiting states. PROPUESTOS (acceso por cédula, §D). */
export const CLAIM_TEXTS = {
  title: 'Activar mi cuenta',
  subtitle: 'Así tu residente sabe que eres tú y puedes enviar reportes.',
  back: 'Volver',
  cedulaEnding: 'Cédula terminada en',
  notYou: '¿No eres tú? Cambiar de cuenta',
  companyLabel: '¿En qué empresa trabajas?',
  roleLabel: '¿Qué haces en la obra?',
  codeLabel: 'Código de la obra',
  codeHint: 'Te lo da tu residente.',
  consentCheck: 'Autorizo el uso de mis datos para darme la cuenta.',
  consentRead: 'Leer la autorización',
  consentTitle: 'Autorización de datos',
  consentVersion: 'Versión',
  send: 'ENVIAR',
  office: 'Soy de la oficina',
  markAttendance: 'MARCAR ASISTENCIA',
  readingIdentity: 'Buscando tu perfil de asistencia…',
} as const;

export const CLAIM_ROLE_TEXTS = {
  residente: {
    label: 'Residente',
    description: 'Llevas la obra y envías el reporte del día.',
  },
  almacenista: {
    label: 'Almacenista',
    description: 'Llevas el almacén y cuentas lo que entra y sale.',
  },
  sst: {
    label: 'SST',
    description: 'Cuidas la salud y la seguridad de la gente de la obra.',
  },
} as const;

/** Errors under a field, and the states that ask for something else first. */
export const CLAIM_PROBLEM_TEXTS = {
  company: 'Escribe tu empresa.',
  companyLong: 'El nombre de la empresa es demasiado largo.',
  role: 'Elige qué haces en la obra.',
  code: 'Escribe el código de la obra.',
  consent: 'Para activar tu cuenta tienes que autorizar el uso de tus datos.',
} as const;

export const CLAIM_STAGE_TEXTS = {
  noProfileTitle: 'Primero tu asistencia',
  noProfileBody:
    'Para activar tu cuenta necesitamos tu perfil de asistencia, el de tu cara. Se crea al marcar tu entrada.',
  badCedulaTitle: 'No pudimos usar la cédula de tu perfil',
  badCedulaBody:
    'Corrígela en tu perfil de asistencia, con tu cara, y vuelve a intentar.',
  needsMarkTitle: 'Marca tu entrada primero',
  needsMarkBody:
    'Así sabemos que eres tú quien tiene el teléfono. Después vuelves aquí.',
  needsMarkAction: 'MARCA TU ENTRADA PRIMERO',
  offlineTitle: 'Necesitas señal',
  offlineBody:
    'Necesitas señal para activar tu cuenta. Sin señal puedes marcar asistencia, como siempre.',
  closedTitle: 'Todavía no se reciben solicitudes',
  closedBody:
    'Intenta más adelante. Mientras tanto, marca tu asistencia como siempre.',
  unavailableTitle: 'Se abre pronto',
  unavailableBody:
    'Activar tu cuenta todavía no está disponible. Mientras tanto, marca tu asistencia como siempre.',
} as const;

/** What a refusal says under the form. None of them says anything about a cédula. */
export const CLAIM_REFUSAL_TEXTS = {
  unknownCode: 'Ese código no es de ninguna obra. Pídeselo a tu residente.',
  checkData:
    'No pudimos recibir tu solicitud. Verifica tus datos e intenta otra vez.',
  consentOutdated:
    'La autorización cambió. Actualiza la app y acéptala de nuevo.',
  consentMissing:
    'La autorización de datos aún no está lista. Intenta más adelante.',
  alreadyPending: 'Ya tienes una solicitud esperando aprobación.',
  pendingOfAnother:
    'Este teléfono ya tiene una solicitud esperando aprobación de otra persona. Quien la envió debe entrar con su cara o salir de esa cuenta.',
  tooManyToday: 'Ya enviaste varias solicitudes hoy. Intenta mañana.',
  tooManyCodes: 'Escribiste varios códigos incorrectos hoy. Intenta mañana.',
  queueFull:
    'Hay muchas solicitudes en esa obra. Avisa a tu residente e intenta más tarde.',
  closed: 'Todavía no se reciben solicitudes. Intenta más adelante.',
  notAllowed: 'Esta cuenta no puede pedir acceso.',
  needsSignal: 'Para este paso necesitas señal. Lo que escribiste sigue aquí.',
  offline:
    'Sin señal. Lo que escribiste sigue aquí: intenta otra vez cuando vuelva.',
  other: 'No pudimos enviar tu solicitud. Intenta de nuevo.',
} as const;

/** Why the phone's own account was not created: no loop, no new try by itself. */
export const DEVICE_FAILURE_TEXTS = {
  captcha: 'No pudimos activar tu cuenta ahora. Intenta más tarde.',
  rateLimited: 'Hay muchos teléfonos activándose. Intenta en unos minutos.',
  unavailable:
    'La activación de cuentas no está disponible por ahora. Intenta más tarde.',
  closed: CLAIM_REFUSAL_TEXTS.closed,
  offline: CLAIM_REFUSAL_TEXTS.offline,
  other: 'No pudimos activar tu cuenta ahora. Intenta más tarde.',
} as const;

export const WAITING_TEXTS = {
  pendingTitle: 'Esperando aprobación',
  pendingBody:
    'Tu solicitud llegó. Alguien de tu obra o de la oficina debe aprobarte. Mientras tanto, marca como siempre.',
  askAgain: 'PREGUNTAR OTRA VEZ',
  notYet: 'Todavía no la aprueban.',
  offline: 'Sin señal. Preguntamos cuando vuelva.',
  askFailed: 'No pudimos preguntar ahora. Intenta de nuevo en un momento.',
  cancel: 'Cancelar mi solicitud',
  cancelTitle: '¿Cancelar tu solicitud?',
  cancelBody:
    'Tu residente ya no la verá. Puedes enviar otra cuando quieras, pero cuenta en las solicitudes del día.',
  cancelConfirm: 'SÍ, CANCELAR MI SOLICITUD',
  cancelKeep: 'No, la dejo',
  cancelOffline: 'Para cancelar necesitas señal.',
  cancelFailed: 'No pudimos cancelar ahora. Intenta de nuevo en un momento.',
  approvedTitle: 'Tu cuenta fue aprobada',
  approvedBody:
    'Necesitamos señal un momento para abrirla. Mientras tanto, marca como siempre.',
  openAccount: 'ABRIR MI CUENTA',
  rejectedTitle: 'No aprobaron tu cuenta',
  rejectedBody:
    'Puede ser la obra o los datos. Habla con tu residente y envía otra vez.',
  sendAgain: 'ENVIAR DE NUEVO',
  deactivatedTitle: 'Tu cuenta está desactivada',
  deactivatedBody:
    'Se pasó a otro teléfono o la desactivaron. Si es un error, habla con la oficina. Puedes marcar asistencia como siempre.',
  leave: 'Salir de esta cuenta',
  markAttendance: 'MARCAR ASISTENCIA',
} as const;

export const INVITE_TEXTS = {
  title: '¿Reportas en tu obra?',
  body: 'Activa tu cuenta para enviar reportes. Marcar asistencia sigue igual.',
  activate: 'Activar mi cuenta',
  notNow: 'Ahora no',
} as const;

/** The phone's own account is one person's: anyone else sees this instead of it. */
export const LOCKED_TEXTS = {
  title: 'Cuenta de otra persona',
  ofAnother: (name: string) =>
    `Esta cuenta es de ${name}. Para abrirla, esa persona debe marcar con su cara.`,
  unreadable:
    'No pudimos comprobar quién eres. Abre la asistencia e inténtalo de nuevo.',
  unbound:
    'No sabemos quién activó esta cuenta en este teléfono. Para usarla, sal de ella y actívala otra vez.',
  gone: 'La persona que activó esta cuenta ya no está en este teléfono.',
  enterWithFace: 'ENTRAR CON SU CARA',
  markAttendance: 'MARCAR ASISTENCIA',
  leave: 'Salir de esta cuenta',
} as const;

/** Leaving a phone's own account cannot be undone from the phone. */
export const DEVICE_SIGN_OUT_TEXTS = {
  title: 'Salir de esta cuenta',
  body: 'No se puede deshacer desde este teléfono: para volver tendrías que activar tu cuenta otra vez y esperar otra aprobación.',
  none: 'No tienes reportes sin enviar.',
  unknown: 'No pudimos contar tus reportes sin enviar.',
  waiting: (count: number) =>
    count === 1
      ? 'Tienes 1 reporte sin enviar. Si sales, no saldrá desde este teléfono.'
      : `Tienes ${count} reportes sin enviar. Si sales, no saldrán desde este teléfono.`,
  sendFirst: 'ENVIAR PRIMERO',
  confirm: 'SALIR DE ESTA CUENTA',
  keep: 'No salir',
  signingOut: 'Saliendo…',
} as const;
