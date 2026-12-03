import { describe, expect, it } from 'vitest'
import {
  ACCESS_STATUS_LABELS,
  eraseSummary,
  eventLine,
  moveSummary,
  needsAttention,
  PEOPLE_TEXTS,
  registerSummary,
  resetSummary,
} from '~/features/people/labels'
import { person } from '~/features/people/test-fixtures'
import { AccessEventKind, AccessStatus, ClaimableRole } from '~/features/people/types'

const NOW = new Date('2026-12-10T12:00:00Z')

describe('the texts of «Personas»', () => {
  it('restates who and what before registering', () => {
    expect(
      registerSummary(
        { projectId: 'x', cedula: '1234567', name: 'Juan Pérez', company: 'Klima', role: ClaimableRole.STOREKEEPER },
        'Solé',
      ),
    ).toBe('Vas a registrar a Juan Pérez (cédula 1234567) como almacenista de Solé.')
  })

  it('says what restoring access does, and says PIN', () => {
    expect(resetSummary(person())).toContain('Su PIN actual deja de servir y el teléfono de Luis Gómez pierde el acceso.')
    expect(moveSummary(person(), 'Otra')).toContain('a Otra')
  })

  it('hands the key over in person, once, with seven days and the PIN', () => {
    expect(PEOPLE_TEXTS.keyInstruction).toBe(
      'Entrégale esta clave temporal en persona. Sirve una sola vez y vence en 7 días. Con ella entra por primera vez y elige su PIN.',
    )
  })

  it('names the prerequisites before the switch is turned on', () => {
    expect(PEOPLE_TEXTS.accessOnWarning).toContain('texto de autorización de datos')
    expect(PEOPLE_TEXTS.accessOnWarning).toContain('cuentas sin correo')
    expect(PEOPLE_TEXTS.accessOnWarning).toContain('Acceso por cédula')
  })

  it('reads the latest event, or says there is none', () => {
    expect(eventLine(person())).toBe('Sin novedades.')
    expect(
      eventLine(person({ lastEvent: { kind: AccessEventKind.NEW_PHONE, at: '2026-12-03T15:00:00Z' } })),
    ).toMatch(/^Entró en otro teléfono el .+\.$/)
  })

  it('flags a recent new phone or lockout and any blocked person, and nothing else', () => {
    const recent = '2026-12-08T10:00:00Z'
    const old = '2026-11-20T10:00:00Z'
    expect(needsAttention(person({ lastEvent: { kind: AccessEventKind.NEW_PHONE, at: recent } }), NOW)).toBe(true)
    expect(needsAttention(person({ lastEvent: { kind: AccessEventKind.LOCKED, at: recent } }), NOW)).toBe(true)
    expect(needsAttention(person({ lastEvent: { kind: AccessEventKind.NEW_PHONE, at: old } }), NOW)).toBe(false)
    expect(needsAttention(person({ lastEvent: { kind: AccessEventKind.ACTIVATED, at: recent } }), NOW)).toBe(false)
    expect(needsAttention(person({ status: AccessStatus.BLOCKED }), NOW)).toBe(true)
    expect(needsAttention(person(), NOW)).toBe(false)
  })

  it('a blocked person reads «Acceso bloqueado: restablécelo», and the hint says how it closes', () => {
    expect(ACCESS_STATUS_LABELS[AccessStatus.BLOCKED]).toBe('Acceso bloqueado: restablécelo')
    expect(PEOPLE_TEXTS.blockedHint).toContain('10 intentos')
  })

  it('never says «contraseña»', () => {
    expect(JSON.stringify(PEOPLE_TEXTS).toLowerCase()).not.toContain('contraseña')
  })
})

describe('what erasing a person says it does', () => {
  it('says what is erased, what is kept as the record of the work and that Discord is not touched', () => {
    const text = eraseSummary(person())
    expect(text).toContain('Se borra su nombre, su empresa, su cédula, su PIN y su clave')
    expect(text).toContain('lo que ella hizo con otras fichas')
    expect(text).toContain('reportes y las fotos ya enviados')
    expect(text).toContain('Discord, que este botón no toca')
    expect(text).not.toContain('correo')
  })

  it('names the linked email account when there is one', () => {
    expect(eraseSummary(person({ hasLinkedEmail: true }))).toContain('cuenta de correo unida deja de trabajar')
  })
})
