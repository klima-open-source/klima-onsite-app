/** The words of «Entrar a reportar», «Primera vez» and «Cambiar mi PIN». PROPUESTOS (acceso por cédula y PIN). */
export const ENTRY_TEXTS = {
  loginTitle: 'Entrar a reportar',
  loginSubtitle: 'Con tu cédula y tu PIN. Marcar asistencia sigue igual.',
  firstTitle: 'Primera vez',
  firstSubtitle:
    'Con la clave temporal que te dio tu residente o la oficina. Después elige tu PIN.',
  back: 'Volver',
  cedulaLabel: 'Cédula',
  cedulaEnding: 'Cédula terminada en',
  notYou: '¿No eres tú? Cambiar de cuenta',
  keyLabel: 'Clave temporal (8 números)',
  pinLabel: 'PIN',
  repeatPinLabel: 'Repite tu PIN',
  choosePin: 'Elige tu PIN',
  choosePinHint:
    'De 4 a 8 números. Solo lo pedimos en un teléfono nuevo; aquí te abre tu cara.',
  show: 'Mostrar',
  hide: 'Ocultar',
  enter: 'ENTRAR',
  activate: 'ACTIVAR',
  firstTime: 'Primera vez: tengo una clave temporal',
  forgot: 'Olvidé mi PIN',
  forgotTitle: 'Olvidé mi PIN',
  forgotBody:
    'Pídele a tu residente o a la oficina que restablezca tu acceso. Te darán una clave temporal de 8 números.',
  office: 'Soy de la oficina',
  markAttendance: 'MARCAR ASISTENCIA',
  consentCheck: 'Autorizo el uso de mis datos para darme la cuenta.',
  consentRead: 'Leer la autorización',
  /** The visible text of the policy link (it opens https://sole.tech). */
  consentPolicy: 'sole.tech',
  consentTitle: 'Autorización de datos',
  consentVersion: 'Versión',
  readingIdentity: 'Buscando tu perfil de asistencia…',
  /** Why this phone no longer has her access, when the server said; the first is for when it did not. */
  ended: {
    unknown:
      'Este teléfono ya no tiene acceso: entraste en otro teléfono, o tu acceso cambió. Si es un error, habla con la oficina.',
    other_phone: 'Entraste en otro teléfono. Este ya no tiene acceso.',
    access_restored:
      'La oficina o tu residente restableció tu acceso. Entra otra vez con tu cédula y tu PIN, o con la clave temporal si te dieron una.',
    no_longer_active:
      'Tu acceso ya no está activo. Si es un error, habla con la oficina.',
  },
} as const;

/** Under a field, or above the button when something is missing. */
export const ENTRY_PROBLEM_TEXTS = {
  cedula: 'Escribe tu cédula.',
  cedulaInvalid: 'La cédula no es válida.',
  pin: 'Escribe tu PIN.',
  pinFormat: 'El PIN son de 4 a 8 números.',
  pinMatch: 'Los dos PIN no son iguales.',
  key: 'Escribe la clave temporal.',
  keyShape: 'La clave temporal son 8 números.',
  consent: 'Para activar tu cuenta tienes que autorizar el uso de tus datos.',
} as const;

/** What stands in for the form until the phone has what the entry needs; attendance never waits. */
export const ENTRY_STAGE_TEXTS = {
  noProfileTitle: 'Primero tu asistencia',
  noProfileBody:
    'Para entrar a reportar necesitamos tu perfil de asistencia, el de tu cara. Se crea al marcar tu entrada.',
  needsMarkTitle: 'Marca tu entrada primero',
  needsMarkBody:
    'Así sabemos que eres tú quien tiene el teléfono. Después vuelves aquí.',
  needsMarkAction: 'MARCA TU ENTRADA PRIMERO',
  unavailableTitle: 'Se abre pronto',
  unavailableBody:
    'Entrar con tu cédula todavía no está disponible. Mientras tanto, marca tu asistencia como siempre.',
} as const;

/** What a failed attempt says. None says which part was wrong, or whether a cédula is known. */
export const ENTRY_FAILURE_TEXTS = {
  credentials:
    'La cédula o el PIN no son correctos. Verifica que la cédula de tu perfil de asistencia sea la de tu registro. Si te equivocas varias veces, este teléfono se bloquea un rato.',
  credentialsFirst:
    'La cédula o la clave temporal no son correctas, o la clave ya venció. Si ya elegiste tu PIN, entra con él. Si te equivocas varias veces, este teléfono se bloquea un rato.',
  locked: (minutes: number) =>
    minutes >= 120
      ? `Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en ${Math.ceil(
          minutes / 60,
        )} h.`
      : `Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en ${minutes} min.`,
  lockedHint: 'Es solo este teléfono: tu acceso sigue igual.',
  resetRequired:
    'Acceso bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.',
  unavailable:
    'Entrar con cédula todavía no está disponible. Intenta más tarde.',
  deviceBusy: (minutes: number) =>
    `Hay muchos teléfonos entrando ahora. Intenta de nuevo en ${minutes} min.`,
  deviceUnavailable:
    'La activación de cuentas no está disponible por ahora. Intenta más tarde.',
  offline:
    'Sin señal. Para entrar la primera vez la necesitas; después todo funciona sin ella.',
  unreachable:
    'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
  serverDown: 'El servicio no responde. Intenta en unos minutos.',
  weakPin: 'Elige un PIN menos fácil de adivinar',
  consentRequired:
    'La autorización de datos cambió. Léela y acéptala para entrar.',
  updateRequired: 'Actualiza la app para continuar.',
  update: 'ACTUALIZAR',
  other: 'No pudimos entrar ahora. Intenta de nuevo en un momento.',
} as const;

export const CHANGE_PIN_TEXTS = {
  row: 'Cambiar mi PIN',
  title: 'Cambiar mi PIN',
  current: 'PIN de ahora',
  next: 'PIN nuevo',
  repeat: 'Repite el PIN nuevo',
  save: 'GUARDAR',
  cancel: 'Cancelar',
  done: 'Listo: tu PIN nuevo ya sirve.',
  wrongCurrent: 'El PIN de ahora no es correcto.',
  offline: 'Sin señal. Para cambiar tu PIN necesitas señal.',
  resetRequired:
    'Tu PIN está bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.',
  unreachable:
    'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
  serverDown: 'El servicio no responde. Intenta en unos minutos.',
  unavailable: 'Cambiar el PIN todavía no está disponible. Intenta más tarde.',
  other: 'No pudimos cambiar tu PIN ahora. Intenta de nuevo en un momento.',
} as const;

/** The phone's own account is one person's: anyone else sees this instead of it. */
export const LOCKED_TEXTS = {
  title: 'Cuenta de otra persona',
  ofAnother: (name: string) =>
    `Esta cuenta es de ${name}. Para abrirla, esa persona debe marcar con su cara.`,
  unreadable: 'No pudimos comprobar quién usa este teléfono.',
  retry: 'Reintentar',
  unbound:
    'No sabemos quién entró en esta cuenta en este teléfono. Para usarla, sal de ella y entra otra vez con tu cédula y tu PIN.',
  gone: 'La persona que entró en esta cuenta ya no está en este teléfono.',
  enterWithFace: 'ENTRAR CON SU CARA',
  markAttendance: 'MARCAR ASISTENCIA',
  leave: 'Salir de esta cuenta',
} as const;

/** Leaving a phone's own account: recoverable with the cédula and the PIN, but what was not sent stays here. */
export const DEVICE_SIGN_OUT_TEXTS = {
  title: 'Salir de esta cuenta',
  body: 'Podrás volver a entrar con tu cédula y tu PIN.',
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

export const INVITE_TEXTS = {
  title: '¿Reportas en tu obra?',
  body: 'Entra con tu cédula y tu PIN para enviar reportes. Marcar asistencia sigue igual.',
  activate: 'Entrar a reportar',
  notNow: 'Ahora no',
} as const;

const MONTHS = [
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
] as const;

/** «4 de diciembre de 2026» for a Bogotá day `YYYY-MM-DD`. */
export function longDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} de ${MONTHS[month - 1]} de ${year}`;
}

/** «Eliminar mi cuenta»: what happens, in plain words, and what each answer says. */
export const DELETE_ACCOUNT_TEXTS = {
  row: 'Eliminar mi cuenta',
  title: 'Eliminar mi cuenta',
  whatHappens:
    'La oficina recibe tu solicitud y borra tu nombre, tu cédula y tu PIN de esta app.',
  kept: 'Los reportes y las fotos que ya enviaste se quedan como registro del trabajo, con tu nombre.',
  meanwhile:
    'Tu cuenta sigue funcionando hasta que la oficina atienda la solicitud.',
  unsent:
    'Si queda algún reporte sin enviar en este teléfono, envíalo antes: después no saldrá.',
  attendance:
    'La asistencia con tu cara en este teléfono es un registro aparte, que maneja tu empresa.',
  confirm: 'PEDIR QUE ELIMINEN MI CUENTA',
  keep: 'No pedirlo',
  close: 'Cerrar',
  sending: 'Enviando…',
  sent: (day: string) => `Solicitud enviada el ${longDay(day)}.`,
  sentHint: 'La oficina se encarga. No hay nada más que hacer aquí.',
  offline: 'Sin señal. Para enviar la solicitud necesitas señal.',
  unreachable:
    'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
  serverDown: 'El servicio no responde. Intenta en unos minutos.',
  notBound:
    'Esta cuenta todavía no está ligada a una persona. Entra con tu cédula y tu PIN, y vuelve a intentarlo.',
  other:
    'No pudimos enviar la solicitud ahora. Intenta de nuevo en un momento.',
} as const;
