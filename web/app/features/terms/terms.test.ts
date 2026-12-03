import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { UserRole } from '~/types/user'
import { TermsDecisionSchema } from './schemas'
import {
  TERMS_REQUIRED_ROLES,
  TERMS_TEXT,
  TERMS_VERSION,
  termsRequiredFor,
  unfilledPlaceholders,
} from './text'
import { ClientPlatform } from './types'

describe('who must decide on the terms', () => {
  it("the technician's role is the only one required for now", () => {
    expect(TERMS_REQUIRED_ROLES).toEqual([UserRole.OM_TECHNICIAN])
    expect(termsRequiredFor(UserRole.OM_TECHNICIAN)).toBe(true)
    for (const role of [
      UserRole.RESIDENT,
      UserRole.REGIONAL_LEADER,
      UserRole.COORDINATOR,
      UserRole.QUALITY,
      UserRole.ADMIN,
    ]) {
      expect(termsRequiredFor(role)).toBe(false)
    }
    // A role nobody defined is not asked for anything either.
    expect(termsRequiredFor('viewer' as UserRole)).toBe(false)
  })
})

describe('the text', () => {
  it('has a version that is a date, and the clauses the design promises', () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(TERMS_TEXT).toContain('Términos y condiciones de Klima Onsite')
    expect(TERMS_TEXT).toContain('Si eres técnico de O&M')
    expect(TERMS_TEXT).toContain('Si trabajas en la oficina sin obra asignada')
    expect(TERMS_TEXT).toContain('8. Cambios.')
  })

  it('is version 2: neutral about what the app watches, and says only what the app does', () => {
    expect(TERMS_VERSION).toBe('2026-12-03')
    for (const word of ['alerta', 'de noche', 'vigila', 'sanción', 'investigar']) {
      expect(TERMS_TEXT.toLowerCase()).not.toContain(word)
    }
    expect(TERMS_TEXT).toContain('quién va, a qué proyecto, cuándo, con qué fotos y notas')
    expect(TERMS_TEXT).toContain('antes de cualquier decisión se te escucha')
    expect(TERMS_TEXT).toContain('La ubicación, 24 meses. Los reportes y las visitas, 5 años.')
    expect(TERMS_TEXT.split(/\s+/).length).toBeLessThan(750)
  })

  it('is the text its migration publishes: the hash of the migration is the hash of these words', () => {
    const migration = readFileSync(
      new URL('../../../supabase/migrations/20261203010000_terms_v2.sql', import.meta.url),
      'utf8',
    )
    const hash = createHash('sha256').update(TERMS_TEXT, 'utf8').digest('hex')

    expect(migration).toContain(`('${TERMS_VERSION}', '${hash}')`)
  })

  it('placeholders are found by name', () => {
    expect(unfilledPlaceholders('NIT {NIT}, escribe a {CORREO_DATOS} o ve {URL_POLITICA}.')).toEqual([
      '{NIT}',
      '{CORREO_DATOS}',
      '{URL_POLITICA}',
    ])
    expect(unfilledPlaceholders('{NIT} y otra vez {NIT}')).toEqual(['{NIT}'])
    expect(unfilledPlaceholders('NIT 900.123.456-7, datos@solenium.test, https://solenium.test/datos')).toEqual([])
    // A brace that is not a placeholder is just text.
    expect(unfilledPlaceholders('un {conjunto} y {} vacío')).toEqual([])
  })

  it('has no value left for legal to fill: it can be published as it is, and invents no NIT, e-mail or address', () => {
    expect(unfilledPlaceholders(TERMS_TEXT)).toEqual([])
    expect(TERMS_TEXT).not.toMatch(/https?:\/\/|@|NIT/)
  })
})

describe('TermsDecisionSchema', () => {
  const decision = {
    id: '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d',
    version: '2026-12-01',
    accepted: true,
    platform: ClientPlatform.ANDROID,
    appVersion: '1.0.0',
    clientDecidedAt: '2026-12-02T10:00:00-05:00',
  }

  it('takes a well-formed decision, refusals included', () => {
    expect(TermsDecisionSchema.safeParse(decision).success).toBe(true)
    expect(TermsDecisionSchema.safeParse({ ...decision, accepted: false }).success).toBe(true)
  })

  it.each([
    ['no id of its own', { id: undefined }],
    ['an id that is not one', { id: 'uno' }],
    ['a version that is not a date', { version: 'v1' }],
    ['a platform nobody knows', { platform: 'windows' }],
    ['an empty app version', { appVersion: '' }],
    ['a time without an offset', { clientDecidedAt: '2026-12-02T10:00:00' }],
    ['accepted as a string', { accepted: 'true' }],
  ])('refuses %s', (_case, change) => {
    expect(TermsDecisionSchema.safeParse({ ...decision, ...change }).success).toBe(false)
  })
})
