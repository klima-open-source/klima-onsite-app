import type { NewPerson, RegisteredPerson } from '~/features/people/types'
import { ImportProblem } from '~/features/people/import'
import { AccessEventKind, AccessStatus, ClaimableRole, ImportOutcome, LinkOutcome } from '~/features/people/types'

export const ROLE_OPTION_LABELS: Record<ClaimableRole, string> = {
  [ClaimableRole.RESIDENT]: 'Residente',
  [ClaimableRole.SAFETY_OFFICER]: 'SST',
  [ClaimableRole.STOREKEEPER]: 'Almacenista',
}

export const ACCESS_STATUS_LABELS: Record<AccessStatus, string> = {
  [AccessStatus.REGISTERED]: 'Registrada, sin activar',
  [AccessStatus.ACTIVE]: 'Activa',
  [AccessStatus.RETIRED]: 'Retirada',
  [AccessStatus.BLOCKED]: 'Acceso bloqueado: restablécelo',
}

const ACCESS_EVENT_LABELS: Record<AccessEventKind, string> = {
  [AccessEventKind.REGISTERED]: 'Se registró',
  [AccessEventKind.ACTIVATED]: 'Activó su acceso',
  [AccessEventKind.NEW_PHONE]: 'Entró en otro teléfono',
  [AccessEventKind.LOCKED]: 'Bloqueada por intentos fallidos',
  [AccessEventKind.RESET]: 'Se restableció su acceso',
}

export const IMPORT_OUTCOME_LABELS: Record<ImportOutcome, string> = {
  [ImportOutcome.CREATED]: 'Registradas',
  [ImportOutcome.UPDATED]: 'Nombre corregido (aún no activaban)',
  [ImportOutcome.ALREADY_REGISTERED]: 'Ya estaban registradas',
  [ImportOutcome.DUPLICATE_IN_FILE]: 'Repetidas en el listado',
  [ImportOutcome.INVALID_CEDULA]: 'Cédula no válida',
  [ImportOutcome.INVALID_ROLE]: 'Cargo no válido',
  [ImportOutcome.INVALID_DATA]: 'Datos no válidos',
}

export const IMPORT_PROBLEM_LABELS: Record<ImportProblem, string> = {
  [ImportProblem.INCOMPLETE]: 'Falta el nombre o la empresa, o no caben.',
  [ImportProblem.INVALID_CEDULA]: 'La cédula no es válida.',
  [ImportProblem.NOT_IMPORTED]: 'Solo asistencia, no se importa.',
  [ImportProblem.UNKNOWN_PROJECT]: 'Obra desconocida: se importa sin obra.',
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
  tabImport: 'Importar listado',

  registerDescription:
    'Escribe los datos de la persona. Al confirmar recibirás una clave temporal para entregársela en persona.',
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

  keyTitle: 'Clave temporal',
  keyInstruction:
    'Entrégale esta clave temporal en persona. Sirve una sola vez y vence en 7 días. Con ella entra por primera vez y elige su PIN.',
  keyOnlyOnce: 'No se vuelve a mostrar: al cerrar esta ventana ya no podrás verla. Solo se cierra con «Ya la entregué».',
  keyFor: (name: string) => `Clave temporal para ${name}`,
  keyCopy: 'Copiar la clave temporal',
  keyCopied: 'Copiado',
  keyClose: 'Ya la entregué',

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
  blockedHint: 'Su PIN se cerró tras 10 intentos fallidos (o su clave temporal tras 30). Solo se abre restableciendo su acceso.',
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
  link: 'Unir con cuenta de correo',
  linkTitle: 'Unir con cuenta de correo',
  linkConfirm: 'SÍ, UNIR',
  linkEmail: 'Correo de su cuenta',
  unlink: 'Quitar cuenta de correo',
  unlinkTitle: 'Quitar cuenta de correo',
  unlinkConfirm: 'SÍ, QUITAR',
  unlinkReason: 'Motivo (obligatorio si la persona ya activó su acceso)',
  unlinkedNotice: (name: string, ended: number) =>
    `Cuenta de correo quitada: ${name}.${ended > 0 ? ` Terminaron ${ended} obra(s) que había heredado de esa cuenta.` : ''}`,
  erase: 'Borrar a esta persona',
  eraseTitle: 'Borrar a esta persona',
  eraseConfirm: 'SÍ, BORRAR',
  erasedNotice: (name: string) => `Borrada: ${name}.`,
  deletionRequested: (date: string) => `Pidió eliminar su cuenta el ${date}.`,
  changeRole: 'Cambiar cargo',
  changeRoleTitle: 'Cambiar cargo',
  changeRoleConfirm: 'SÍ, CAMBIAR',
  roleChangedNotice: (name: string) => `Cargo corregido: ${name}.`,
  searchSubmit: 'Buscar',
  searchLabel: 'Buscar por nombre o últimos 4 de la cédula',
  filterStatus: 'Estado',
  filterRole: 'Cargo',
  filterAll: 'Todos',
  filterNoActivated: 'Registradas, sin activar',
  keyQuotaNear: (used: number, cap: number) =>
    `Has entregado ${used} de ${cap} claves temporales hoy. Al llegar al tope hay que esperar a mañana o pedirle a otra persona que las entregue.`,
  linkedEmail: 'Tiene una cuenta de correo unida.',
  linkedEmailMismatch: 'La cuenta de correo unida ya no coincide (sin confirmar o de otro cargo): no se lee ni se hereda de ella.',
  linkedNotice: (name: string) => `Unida con su cuenta de correo: ${name}.`,
  importEmailFailedTitle: 'Filas cuyo correo no se unió (la persona sí quedó registrada)',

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

  importDescription:
    'Pega las filas copiadas de la hoja de cálculo, con las columnas en este orden: nombre, empresa, cédula, cargo y, si lo tiene, código de la obra y el correo de la cuenta que ya tiene (para unirla a la persona). Nadie recibe clave temporal: se entrega una por una, con «Restablecer acceso».',
  importPlaceholder: 'Persona Prueba\tEmpresa Falsa\t1000000001\tAlmacenista\tSOLE\tcorreo@ejemplo.test',
  importTextLabel: 'Filas del listado',
  importPreview: 'Vista previa',
  importColumnNumber: 'Fila',
  importColumnName: 'Nombre',
  importColumnRole: 'Cargo',
  importColumnProblem: 'Observación',
  importRoleNone: 'Según el cargo del listado',
  importRoleFor: (name: string) => `Cargo de ${name}`,
  importNoProject: 'sin obra',
  importProjectRetry: 'Reintentar cargar las obras',
  importProjectsLoading: 'Cargando las obras…',
  importWithoutProject: (count: number) =>
    `Importar ${count} persona(s) sin obra: su código de obra no existe. Después solo se les da obra una por una, con «Mover de obra».`,
  importProjectLoadError: 'No pudimos cargar las obras: no se puede importar un listado con códigos de obra hasta que carguen.',
  importCount: (sendable: number, total: number) => `Se importarán ${sendable} de ${total} filas.`,
  importSubmit: 'IMPORTAR',
  importBusy: 'Importando…',
  importSummaryTitle: 'Resultado de la importación',
  importSkipped: (count: number) => `${count} fila(s) con problemas conocidos no se enviaron.`,
  importFailedTitle: 'Filas que no se importaron',
  importFailedRow: (number: number) => `Fila ${number}`,
  importInterrupted: 'La importación se interrumpió. Lo que ya pasó no se repite si vuelves a importar el mismo listado.',
} as const

/** «Vas a registrar a Juan Pérez como almacenista de Solé.» */
export function registerSummary(person: NewPerson, projectName: string): string {
  const role = ROLE_OPTION_LABELS[person.role].toLowerCase()
  return `Vas a registrar a ${person.name} (cédula ${person.cedula}) como ${role} de ${projectName}.`
}

export function resetSummary(person: RegisteredPerson): string {
  return `Vas a restablecer el acceso de ${person.name}. Su PIN actual deja de servir y el teléfono de ${person.name} pierde el acceso. Recibirás una clave temporal nueva para entregársela en persona.`
}

export function retireSummary(person: RegisteredPerson): string {
  return `Vas a retirar a ${person.name} (${ROLE_OPTION_LABELS[person.role].toLowerCase()}). Dejará de poder entrar y enviar reportes.`
}

export function reinstateSummary(person: RegisteredPerson): string {
  return `Vas a reintegrar a ${person.name} como ${ROLE_OPTION_LABELS[person.role].toLowerCase()}. Recupera su obra y, si nunca activó, necesita una clave temporal nueva.`
}

/** What the office is told before joining a person to the account she has with an email. */
export function linkSummary(person: RegisteredPerson): string {
  return `Vas a unir a ${person.name} con la cuenta de correo que ya tiene. Sus reportes de esa cuenta y de sus teléfonos se verán juntos; la cuenta de correo sigue funcionando igual.`
}

/** What the office is told before taking an email account away from a person. */
export function unlinkSummary(person: RegisteredPerson): string {
  return `Vas a quitarle a ${person.name} la cuenta de correo que le uniste: sus reportes de esa cuenta dejarán de verse con los suyos. La cuenta de correo sigue funcionando igual.`
}

export const LINK_OUTCOME_LABELS: Record<LinkOutcome, string> = {
  [LinkOutcome.LINKED]: 'Unida.',
  [LinkOutcome.PERSON_NOT_FOUND]: 'La persona no existe.',
  [LinkOutcome.UNKNOWN_ACCOUNT]: 'No hay una cuenta con ese correo.',
  [LinkOutcome.ACCOUNT_TAKEN]: 'Esa cuenta ya está unida a otra persona.',
  [LinkOutcome.NOT_ALLOWED]: 'La cuenta no tiene el correo confirmado o no es del mismo cargo.',
}

/** What the office is told before erasing a person: what goes and what stays, as `erase_person` does it. */
export function eraseSummary(person: RegisteredPerson): string {
  const email = person.hasLinkedEmail
    ? ' Su cuenta de correo unida deja de trabajar en las obras y se separa de ella (el rol de esa cuenta en Supabase sigue siendo del dueño).'
    : ''
  return `Vas a borrar a ${person.name}. Se borra su nombre, su empresa, su cédula, su PIN y su clave, y su nombre en las copias de sus eventos, en lo que ella hizo con otras fichas (registrar, restablecer, unir) y en sus obras. Queda retirada: su teléfono se queda sin acceso y sin obra.${email} Se conserva, porque es el registro del trabajo («quién reportó»): el nombre con que firmó los reportes y las fotos ya enviados, los registros de visita y los mensajes que ya se publicaron en Discord, que este botón no toca; y el registro de lo que se hizo con su ficha. No se puede deshacer.`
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
