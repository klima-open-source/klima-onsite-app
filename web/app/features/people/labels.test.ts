import { describe, expect, it } from 'vitest'
import {
  approveSummary,
  cannotDecideNote,
  CLAIM_LIMIT_LABELS,
  claimNotes,
  elapsedSince,
  PEOPLE_TEXTS,
  reinstateSummary,
  retireSummary,
} from '~/features/people/labels'
import { claim, person } from '~/features/people/test-fixtures'
import { ClaimableRole, ClaimKind } from '~/features/people/types'

describe('the approver’s texts', () => {
  it('restates who, what role and where before approving', () => {
    expect(approveSummary(claim(), ClaimableRole.STOREKEEPER)).toBe(
      'Vas a aprobar a Juan Pérez como almacenista de Solé. Podrá enviar reportes de esta obra.',
    )
    expect(approveSummary(claim(), ClaimableRole.SAFETY_OFFICER)).toContain('como sst de Solé')
  })

  it('names the person in every confirmation', () => {
    expect(retireSummary(person())).toContain('Luis Gómez')
    expect(reinstateSummary(person())).toContain('Luis Gómez')
  })

  it('puts a badge for each thing the approver must weigh, and none for a plain claim', () => {
    expect(claimNotes(claim())).toEqual([])
    const badges = claimNotes(
      claim({
        duplicatePending: true,
        nameDiffers: true,
        personOrphaned: true,
        kind: ClaimKind.PHONE_CHANGE,
      }),
    ).map(({ badge }) => badge)
    expect(badges).toEqual([
      PEOPLE_TEXTS.badgeDuplicate,
      PEOPLE_TEXTS.badgeNameDiffers,
      PEOPLE_TEXTS.badgeOrphaned,
      PEOPLE_TEXTS.kindPhoneChange,
    ])
  })

  it('says how long ago in plain Spanish', () => {
    const now = new Date('2026-12-03T15:00:00Z')
    expect(elapsedSince('2026-12-03T14:59:50Z', now)).toBe('Hace un momento')
    expect(elapsedSince('2026-12-03T14:40:00Z', now)).toBe('Hace 20 min')
    expect(elapsedSince('2026-12-03T12:00:00Z', now)).toBe('Hace 3 h')
    expect(elapsedSince('2026-12-02T14:00:00Z', now)).toBe('Hace 1 día')
    expect(elapsedSince('2026-11-30T14:00:00Z', now)).toBe('Hace 3 días')
  })

  it('says what a phone change really does: the person moves to this phone and keeps her role', () => {
    const change = claim({ kind: ClaimKind.PHONE_CHANGE, cedulaLinked: true, effectiveRole: ClaimableRole.STOREKEEPER })
    expect(approveSummary(change, ClaimableRole.RESIDENT)).toBe(
      'Vas a pasar a Juan Pérez a este teléfono. Sigue como almacenista de Solé.',
    )
  })

  it('describes the limits as the database applies them', () => {
    expect(CLAIM_LIMIT_LABELS.retentionDays.label).toBe(
      'Días que se guardan los datos de una solicitud rechazada o vencida',
    )
    expect(CLAIM_LIMIT_LABELS.retentionDays.hint).toBe(
      'Pasado este plazo se borran de esa solicitud el nombre, la empresa y la cédula (su huella).',
    )
    expect(CLAIM_LIMIT_LABELS.maxClaimsPerDigestAccountDay.label).toBe(
      'Solicitudes por teléfono con la misma cédula en 24 horas',
    )
    expect(CLAIM_LIMIT_LABELS.maxClaimsPerDigestAccountDay.hint).toContain('No se cuenta entre teléfonos distintos')
  })

  it('names what must be ready before the claims are opened', () => {
    expect(PEOPLE_TEXTS.claimsOpenOpenWarning).toContain('autorización de datos')
    expect(PEOPLE_TEXTS.claimsOpenOpenWarning).toContain('CAPTCHA')
    expect(PEOPLE_TEXTS.claimsOpenOpenWarning).toContain('Acceso por cédula: encendido')
  })

  it('tells a lost rotation that the previous code may no longer work', () => {
    expect(PEOPLE_TEXTS.codeRotateFailed).toContain('código anterior ya no funcione')
  })

  it('shows the server’s reason in place of the buttons, or a plain line without one', () => {
    const reason = 'Esa persona ya está registrada. Lo resuelve la oficina.'
    expect(cannotDecideNote(claim({ canDecide: false, cannotDecideReason: reason }))).toBe(reason)
    expect(cannotDecideNote(claim({ canDecide: false, heldForOffice: true }))).toBe('La decide la oficina')
    expect(cannotDecideNote(claim({ canDecide: false }))).toBe('No la puedes decidir tú')
  })

  it('writes the count in the tab and the nav entry only once it is known', () => {
    expect(PEOPLE_TEXTS.tabPendingCount(null)).toBe('Por aprobar')
    expect(PEOPLE_TEXTS.tabPendingCount(4)).toBe('Por aprobar · 4')
    expect(PEOPLE_TEXTS.navPending(4)).toBe('Personas por aprobar · 4')
  })

  it('says who changed the settings last, and when nobody did', () => {
    expect(PEOPLE_TEXTS.lastChange('Karol', '3/12/2026')).toBe('Último cambio: Karol, 3/12/2026.')
    expect(PEOPLE_TEXTS.lastChange(null, null)).toBe('Nadie ha cambiado estos ajustes todavía.')
  })

  it('names the list for who reads it: storekeepers for a resident, people for the office', () => {
    expect(PEOPLE_TEXTS.tabStorekeepers).toBe('Almacenistas de mi obra')
    expect(PEOPLE_TEXTS.tabPeople).toBe('Personas')
  })
})
