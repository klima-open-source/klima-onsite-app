import type { ClaimLimits, PendingClaim, PersonOfProject } from '~/features/people/types'
import { claimKeepsRole } from '~/features/people/claims'
import { ClaimableRole, ClaimKind, PersonStatus, RejectReason } from '~/features/people/types'

export const CLAIMABLE_ROLE_LABELS: Record<ClaimableRole, string> = {
  [ClaimableRole.RESIDENT]: 'Residente',
  [ClaimableRole.SAFETY_OFFICER]: 'SST',
  [ClaimableRole.STOREKEEPER]: 'Almacenista',
}

export const REJECT_REASON_LABELS: Record<RejectReason, string> = {
  [RejectReason.NOT_FROM_HERE]: 'No es de esta obra',
  [RejectReason.WRONG_DATA]: 'Los datos no son correctos',
  [RejectReason.NOT_KNOWN]: 'No lo conozco',
}

export const PERSON_STATUS_LABELS: Record<PersonStatus, string> = {
  [PersonStatus.REGISTERED]: 'Registrada',
  [PersonStatus.ACTIVE]: 'Activa',
  [PersonStatus.RETIRED]: 'Retirada',
}

export const CLAIM_LIMIT_LABELS: Record<keyof ClaimLimits, { label: string; hint: string }> = {
  approverWindow: {
    label: 'Solicitudes que ve el residente',
    hint: 'Las más antiguas de cada obra; el resto las ve la oficina.',
  },
  maxPendingPerProject: {
    label: 'Solicitudes esperando por obra',
    hint: 'Con más esperando, esa obra no recibe solicitudes nuevas hasta que se decidan.',
  },
  maxClaimsPerProjectDay: {
    label: 'Solicitudes por obra en 24 horas',
    hint: 'Tope de solicitudes nuevas de una obra, las que esperan y las aprobadas, en las últimas 24 horas.',
  },
  maxClaimsPerAccountDay: {
    label: 'Solicitudes por teléfono en 24 horas',
    hint: 'Cuántas veces puede enviar solicitud un mismo teléfono en las últimas 24 horas.',
  },
  maxClaimsPerDigestAccountDay: {
    label: 'Solicitudes por teléfono con la misma cédula en 24 horas',
    hint: 'Cuántas veces puede un mismo teléfono enviar la misma cédula. No se cuenta entre teléfonos distintos.',
  },
  pendingDays: {
    label: 'Días que espera una solicitud',
    hint: 'Pasado este plazo sin decisión, la solicitud vence.',
  },
  retentionDays: {
    label: 'Días que se guardan los datos de una solicitud rechazada o vencida',
    hint: 'Pasado este plazo se borran de esa solicitud el nombre, la empresa y la cédula (su huella).',
  },
}

export const PEOPLE_TEXTS = {
  pageTitle: 'Personas',
  pageDescription: 'Quién pide entrar a la obra, quién trabaja en ella y el código para unirse.',
  tabPending: 'Por aprobar',
  tabPeople: 'Personas',
  tabStorekeepers: 'Almacenistas de mi obra',
  tabPendingCount: (total: number | null) => (total === null ? 'Por aprobar' : `Por aprobar · ${total}`),
  navPendingPlain: 'Personas por aprobar',
  navPending: (total: number) => `Personas por aprobar · ${total}`,
  lastChange: (name: string | null, when: string | null) =>
    name && when ? `Último cambio: ${name}, ${when}.` : 'Nadie ha cambiado estos ajustes todavía.',
  tabCode: 'Código de la obra',
  tabSettings: 'Ajustes',

  pendingEmptyTitle: 'No hay personas por aprobar',
  pendingEmptyDescription: 'Cuando alguien pida entrar a tu obra con el código, aparece aquí.',
  pendingLoadError: 'No pudimos cargar las solicitudes.',
  approvedNotice: (name: string) => `Aprobado: ${name}.`,
  rejectedNotice: (name: string) => `No aprobado: ${name}.`,
  approve: 'APROBAR',
  reject: 'RECHAZAR',
  loadMore: 'Cargar más',
  roleChoiceLabel: 'Cargo que se le da',
  rejectReasonLabel: 'Motivo',
  rejectReasonRequired: 'Elige el motivo para continuar.',
  rejectTitle: 'Rechazar solicitud',
  rejectConfirm: 'RECHAZAR',
  approveTitle: 'Aprobar solicitud',
  approveConfirm: 'SÍ, APROBAR',

  badgeDuplicate: 'Hay otra solicitud con esta cédula',
  badgeDuplicateHint: 'Otra cuenta espera con la misma cédula. Confirma quién es antes de aprobar.',
  badgeNameDiffers: 'El nombre no coincide',
  badgeNameDiffersHint: 'Esta cédula ya está registrada con otro nombre que el que escribió.',
  badgeOrphaned: 'Cuenta sin teléfono',
  badgeOrphanedHint: 'La persona ya existía y perdió su cuenta. La oficina la vuelve a unir.',
  badgeHeldForOffice: 'La decide la oficina',
  badgeCannotDecide: 'No la puedes decidir tú',
  kindPhoneChange: 'Cambio de teléfono',
  kindPhoneChangeHint: 'Ya tenía un teléfono. Confírmalo con la persona antes de aprobar.',
  kindTransfer: 'Traslado de obra',
  kindTransferHint: 'Ya trabaja en otra obra. Confirma el traslado antes de aprobar.',

  peopleEmptyTitle: 'Aún no hay personas',
  peopleEmptyDescription: 'Quien se apruebe aparece aquí.',
  storekeepersEmptyTitle: 'Aún no hay almacenistas en tu obra',
  storekeepersEmptyDescription: 'Los almacenistas que apruebes aparecen aquí.',
  peopleLoadError: 'No pudimos cargar las personas.',
  retire: 'RETIRAR',
  reinstate: 'REINTEGRAR',
  retireTitle: 'Retirar persona',
  retireConfirm: 'SÍ, RETIRAR',
  reinstateTitle: 'Reintegrar persona',
  reinstateConfirm: 'SÍ, REINTEGRAR',
  retiredNotice: (name: string) => `Retirada: ${name}.`,
  reinstatedNotice: (name: string) => `Reintegrada: ${name}.`,
  noProject: 'Sin obra',
  cedulaEndsIn: 'Cédula terminada en',
  claimsRole: 'Dice ser:',
  chooseReason: 'Elige un motivo',
  keepsRole: (role: string) => `Conserva su cargo: ${role}.`,

  codeDescription:
    'La persona lo escribe al pedir su cuenta. Solo se muestra una vez, cuando lo generas.',
  codeRotatedAt: (when: string) => `Último código generado: ${when}.`,
  codeNever: 'Esta obra todavía no tiene código.',
  codeGenerate: 'Generar código nuevo',
  codeConfirmTitle: 'Generar código nuevo',
  codeConfirmDescription: 'El código anterior deja de funcionar ahora mismo. ¿Generar uno nuevo?',
  codeConfirm: 'SÍ, GENERAR',
  codeShownTitle: 'Código de la obra',
  codeShownInstruction:
    'Entrégaselo a la persona ahora. No se vuelve a mostrar: al cerrar esta ventana ya no podrás verlo.',
  codeCopy: 'Copiar código',
  codeCopied: 'Copiado',
  codeClose: 'Listo, ya lo entregué',
  codeRotateFailed:
    'Es posible que el código anterior ya no funcione y que el nuevo no se haya mostrado. Genera uno nuevo para estar seguro.',
  codeProjectLabel: 'Obra',
  codeOwnProject: 'Mi obra',
  codeProjectsError: 'No pudimos cargar las obras.',
  codeConfirmProject: (name: string) => `El código anterior de ${name} deja de funcionar ahora mismo. ¿Generar uno nuevo?`,
  settingsChanged:
    'Otra persona cambió los ajustes mientras los editabas. Los mostramos como están ahora: vuelve a hacer el cambio.',
  codeStatusError: 'No pudimos saber cuándo se generó el último código.',

  settingsLoadError: 'No pudimos cargar los ajustes.',
  claimsOpenLabel: 'Recibir solicitudes',
  claimsOpenOn: 'Abiertas: las personas pueden pedir su cuenta.',
  claimsOpenOff: 'Cerradas: nadie puede pedir su cuenta.',
  claimsOpenCloseTitle: 'Cerrar las solicitudes',
  claimsOpenCloseWarning:
    'Nadie podrá pedir su cuenta en ninguna obra hasta que las abras de nuevo. Las que ya esperan siguen esperando.',
  claimsOpenOpenTitle: 'Abrir las solicitudes',
  claimsOpenOpenWarning:
    'Cualquier persona con el código de una obra podrá pedir su cuenta y los residentes empezarán a recibir solicitudes. Antes de abrir confirma que el texto de autorización de datos está publicado, que el CAPTCHA está activo y que el instructivo «Acceso por cédula: encendido» está hecho en orden.',
  requiresCodeLabel: 'Exigir el código de la obra',
  requiresCodeOn: 'Solo entra a pedir quien tiene el código.',
  requiresCodeOff: 'No se exige el código: cualquiera puede pedir entrar a cualquier obra.',
  requiresCodeOffTitle: 'Dejar de exigir el código',
  requiresCodeOffWarning:
    'Cualquiera podrá pedir entrar a cualquier obra sin código. En producción debe estar exigido.',
  requiresCodeOnTitle: 'Volver a exigir el código',
  requiresCodeOnWarning: 'Quien no tenga el código de la obra ya no podrá pedir su cuenta.',
  switchConfirm: 'SÍ, CAMBIAR',
  limitsTitle: 'Límites',
  limitsRange: (min: number, max: number) => `Entre ${min} y ${max}.`,
  limitsSave: 'GUARDAR LÍMITES',
  limitsSaved: 'Límites guardados.',
  switchesSaved: 'Ajuste guardado.',
} as const

/** «Vas a aprobar a Juan Pérez como almacenista de Solé. Podrá enviar reportes de esta obra.» */
export function approveSummary(claim: PendingClaim, role: ClaimableRole): string {
  if (claimKeepsRole(claim)) {
    const kept = CLAIMABLE_ROLE_LABELS[claim.effectiveRole].toLowerCase()
    return `Vas a pasar a ${claim.claimedName} a este teléfono. Sigue como ${kept} de ${claim.project.name}.`
  }
  const roleName = CLAIMABLE_ROLE_LABELS[role].toLowerCase()
  return `Vas a aprobar a ${claim.claimedName} como ${roleName} de ${claim.project.name}. Podrá enviar reportes de esta obra.`
}

export function rejectSummary(claim: PendingClaim): string {
  return `Vas a rechazar la solicitud de ${claim.claimedName} (${CLAIMABLE_ROLE_LABELS[claim.requestedRole].toLowerCase()} de ${claim.project.name}). La persona verá que no la aprobaron.`
}

export function retireSummary(person: PersonOfProject): string {
  return `Vas a retirar a ${person.name} (${CLAIMABLE_ROLE_LABELS[person.role].toLowerCase()}). Dejará de poder enviar reportes y de entrar a la obra.`
}

export function reinstateSummary(person: PersonOfProject): string {
  return `Vas a reintegrar a ${person.name} como ${CLAIMABLE_ROLE_LABELS[person.role].toLowerCase()}. Su obra no vuelve sola: la oficina se la asigna.`
}

/** «Hace 20 min», «Hace 3 h», «Hace 2 días». */
export function elapsedSince(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return 'Hace un momento'
  if (minutes < 60) return `Hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Hace ${hours} h`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'Hace 1 día' : `Hace ${days} días`
}

export interface ClaimNote {
  badge: string
  hint: string
}

/** What the approver should weigh before deciding, in the order that matters: the badges of a card. */
export function claimNotes(claim: PendingClaim): ClaimNote[] {
  const notes: ClaimNote[] = []
  if (claim.duplicatePending) {
    notes.push({ badge: PEOPLE_TEXTS.badgeDuplicate, hint: PEOPLE_TEXTS.badgeDuplicateHint })
  }
  if (claim.nameDiffers) {
    notes.push({ badge: PEOPLE_TEXTS.badgeNameDiffers, hint: PEOPLE_TEXTS.badgeNameDiffersHint })
  }
  if (claim.personOrphaned) {
    notes.push({ badge: PEOPLE_TEXTS.badgeOrphaned, hint: PEOPLE_TEXTS.badgeOrphanedHint })
  }
  if (claim.kind === ClaimKind.PHONE_CHANGE) {
    notes.push({ badge: PEOPLE_TEXTS.kindPhoneChange, hint: PEOPLE_TEXTS.kindPhoneChangeHint })
  }
  if (claim.kind === ClaimKind.TRANSFER) {
    notes.push({ badge: PEOPLE_TEXTS.kindTransfer, hint: PEOPLE_TEXTS.kindTransferHint })
  }
  return notes
}

/** What the card says in place of the buttons: the server's reason, or a plain line when it gave none. */
export function cannotDecideNote(claim: PendingClaim): string {
  if (claim.cannotDecideReason) return claim.cannotDecideReason
  return claim.heldForOffice ? PEOPLE_TEXTS.badgeHeldForOffice : PEOPLE_TEXTS.badgeCannotDecide
}
