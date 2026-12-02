import type { PendingClaim, PersonOfProject } from '~/features/people/types'
import { ClaimableRole, ClaimKind, PersonStatus } from '~/features/people/types'

/** Cards for the tests of this slice: a storekeeper's claim the caller may decide, and a person she may retire. */
export function claim(overrides: Partial<PendingClaim> = {}): PendingClaim {
  return {
    id: '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d',
    claimedName: 'Juan Pérez',
    nameDiffers: false,
    cedulaLast4: '7890',
    company: 'Klima',
    project: { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' },
    requestedRole: ClaimableRole.STOREKEEPER,
    effectiveRole: ClaimableRole.STOREKEEPER,
    kind: ClaimKind.NEW,
    cedulaLinked: false,
    personOrphaned: false,
    duplicatePending: false,
    heldForOffice: false,
    canDecide: true,
    cannotDecideReason: null,
    createdAt: '2026-12-03T14:40:00Z',
    ...overrides,
  }
}

export function person(overrides: Partial<PersonOfProject> = {}): PersonOfProject {
  return {
    id: '9a8b7c6d-5e4f-4321-8a9b-0c1d2e3f4a5b',
    name: 'Luis Gómez',
    cedulaLast4: '1204',
    company: 'Klima',
    role: ClaimableRole.STOREKEEPER,
    status: PersonStatus.ACTIVE,
    project: { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' },
    since: '2026-11-01T12:00:00Z',
    canRetire: true,
    ...overrides,
  }
}
