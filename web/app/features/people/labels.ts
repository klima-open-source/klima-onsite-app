import type { NewPerson, RegisteredPerson } from '~/features/people/types'
import { AccessEventKind, AccessStatus, ClaimableRole } from '~/features/people/types'

export const ROLE_OPTION_LABELS: Record<ClaimableRole, string> = {
  [ClaimableRole.RESIDENT]: 'Residente',
  [ClaimableRole.SAFETY_OFFICER]: 'SST',
  [ClaimableRole.STOREKEEPER]: 'Almacenista',
}

export const ACCESS_STATUS_LABELS: Record<AccessStatus, string> = {
  [AccessStatus.REGISTERED]: 'Registrada, sin activar',
  [AccessStatus.ACTIVE]: 'Activa',
  [AccessStatus.RETIRED]: 'Retirada',
  [AccessStatus.BLOCKED]: 'Bloqueada',
}

const ACCESS_EVENT_LABELS: Record<AccessEventKind, string> = {
  [AccessEventKind.REGISTERED]: 'Se registró',
  [AccessEventKind.ACTIVATED]: 'Activó su acceso',
  [AccessEventKind.NEW_PHONE]: 'Entró en otro teléfono',
  [AccessEventKind.LOCKED]: 'Bloqueada por intentos fallidos',
  [AccessEventKind.RESET]: 'Se restableció su acceso',
}

/** How many days a new-phone sign-in or a lockout still asks the resident to look at the person's row. */
export const ATTENTION_DAYS = 7

export const PEOPLE_TEXTS = {
  pageTitle: 'Personas',
  pageDescription: 'Registra a quien trabaja en tu obra, entrégale su clave y mantén su acceso al día.',
  tabRegister: 'Registrar persona',
  tabPeople: 'Personas',
  tabStorekeepers: 'Almacenistas de mi obra',
  tabAccess: 'Acceso por cédula',

  registerDescription:
    'Escribe los datos de la persona. Al confirmar recibirás una clave de un solo uso para entregársela en persona.',
  cedulaLabel: 'Cédula',
  cedulaHint: 'Solo números. Puedes escribirla con puntos o espacios.',
  cedulaNormalized: (digits: string) => `Se registrará con el número ${digits}.`,
  nameLabel: 'Nombre completo',
  companyLabel: 'Empresa',
  roleLabel: 'Cargo',
  projectLabel: 'Obra',
  chooseProject: 'Elige la obra',
  projectsError: 'No pudimos cargar las obras.',
  noOwnProject: 'No tienes una obra asignada, así que todavía no puedes registrar a nadie.',
  problemCedula: 'Escribe una cédula de 5 a 12 números.',
  problemName: 'Escribe el nombre completo (de 3 a 120 letras).',
  problemCompany: 'Escribe la empresa (hasta 80 letras).',
  problemProject: 'Elige la obra.',
  registerContinue: 'CONTINUAR',
  registerConfirmTitle: 'Registrar persona',
  registerConfirm: 'SÍ, REGISTRAR',

  keyTitle: 'Clave de un solo uso',
  keyInstruction:
    'Entrégale esta clave en persona. Sirve una sola vez y vence en 7 días. Con ella entra por primera vez y elige su PIN.',
  keyOnlyOnce: 'No se vuelve a mostrar: al cerrar esta ventana ya no podrás verla.',
  keyFor: (name: string) => `Clave para ${name}`,
  keyCopy: 'Copiar clave',
  keyCopied: 'Copiado',
  keyClose: 'Listo, ya se la entregué',

  peopleEmptyTitle: 'Aún no hay personas',
  peopleEmptyDescription: 'Quien registres aparece aquí.',
  storekeepersEmptyTitle: 'Aún no hay almacenistas en tu obra',
  storekeepersEmptyDescription: 'Los almacenistas que registres aparecen aquí.',
  peopleLoadError: 'No pudimos cargar las personas.',
  loadMore: 'Cargar más',
  noProject: 'Sin obra',
  cedulaEndsIn: 'Cédula terminada en',
  noEvent: 'Sin novedades.',
  attentionBadge: 'Mira esta persona',
  attentionHint: 'Hubo un cambio reciente en su acceso. Si no lo esperabas, restablece su acceso.',

  reset: 'Restablecer acceso',
  resetTitle: 'Restablecer acceso',
  resetConfirm: 'SÍ, RESTABLECER',
  retire: 'Retirar',
  retireTitle: 'Retirar persona',
  retireConfirm: 'SÍ, RETIRAR',
  reinstate: 'Reintegrar',
  reinstateTitle: 'Reintegrar persona',
  reinstateConfirm: 'SÍ, REINTEGRAR',
  move: 'Mover de obra',
  moveTitle: 'Mover de obra',
  moveConfirm: 'SÍ, MOVER',
  moveChoose: 'Obra nueva',
  retiredNotice: (name: string) => `Retirada: ${name}.`,
  reinstatedNotice: (name: string) => `Reintegrada: ${name}.`,
  movedNotice: (name: string) => `Movida de obra: ${name}.`,

  accessLoadError: 'No pudimos cargar el ajuste.',
  accessLabel: 'Permitir el acceso por cédula y PIN',
  accessOn: 'Activado: las personas registradas pueden entrar con su cédula y su PIN.',
  accessOff: 'Apagado: nadie puede entrar con cédula y PIN.',
  accessOnTitle: 'Activar el acceso por cédula',
  accessOnWarning:
    'Antes de activarlo confirma que el texto de autorización de datos está publicado, que las cuentas sin correo están habilitadas en Supabase y que hiciste el instructivo «Acceso por cédula», en orden.',
  accessOffTitle: 'Apagar el acceso por cédula',
  accessOffWarning:
    'Nadie podrá entrar con cédula y PIN hasta que lo actives de nuevo. Quien ya está dentro de la app sigue con su sesión.',
  switchConfirm: 'SÍ, CAMBIAR',
  switchSaved: 'Ajuste guardado.',

} as const

/** «Vas a registrar a Juan Pérez como almacenista de Solé.» */
export function registerSummary(person: NewPerson, projectName: string): string {
  const role = ROLE_OPTION_LABELS[person.role].toLowerCase()
  return `Vas a registrar a ${person.name} (cédula ${person.cedula}) como ${role} de ${projectName}.`
}

export function resetSummary(person: RegisteredPerson): string {
  return `Vas a restablecer el acceso de ${person.name}. Su PIN actual deja de servir y este teléfono pierde el acceso. Recibirás una clave nueva para entregársela en persona.`
}

export function retireSummary(person: RegisteredPerson): string {
  return `Vas a retirar a ${person.name} (${ROLE_OPTION_LABELS[person.role].toLowerCase()}). Dejará de poder entrar y enviar reportes.`
}

export function reinstateSummary(person: RegisteredPerson): string {
  return `Vas a reintegrar a ${person.name} como ${ROLE_OPTION_LABELS[person.role].toLowerCase()}. Recupera su obra y, si nunca activó, necesita una clave nueva.`
}

export function moveSummary(person: RegisteredPerson, projectName: string): string {
  return `Vas a mover a ${person.name} a ${projectName}. Dejará de trabajar en su obra actual.`
}

/** «Entró en otro teléfono el 3 dic.» */
export function eventLine(person: RegisteredPerson): string {
  const event = person.lastEvent
  if (event === null) return PEOPLE_TEXTS.noEvent
  const label = ACCESS_EVENT_LABELS[event.kind] ?? PEOPLE_TEXTS.noEvent
  const when = new Date(event.at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })
  return `${label} el ${when}.`
}

/** A recent sign-in on another phone, a recent lockout, or a blocked account: what a resident should notice. */
export function needsAttention(person: RegisteredPerson, now: Date): boolean {
  if (person.status === AccessStatus.BLOCKED) return true
  const event = person.lastEvent
  if (event === null) return false
  const suspicious = event.kind === AccessEventKind.NEW_PHONE || event.kind === AccessEventKind.LOCKED
  const days = (now.getTime() - new Date(event.at).getTime()) / 86_400_000
  return suspicious && days <= ATTENTION_DAYS
}
