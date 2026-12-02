import { describe, expect, it } from 'vitest'
import {
  approveSummary,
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
})
