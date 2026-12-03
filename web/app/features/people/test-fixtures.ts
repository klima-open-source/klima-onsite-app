import type { RegisteredPerson } from '~/features/people/types'
import { AccessStatus, ClaimableRole } from '~/features/people/types'

/** A storekeeper of the caller's project with every action open, for the tests of this slice. */
export function person(overrides: Partial<RegisteredPerson> = {}): RegisteredPerson {
  return {
    id: '9a8b7c6d-5e4f-4321-8a9b-0c1d2e3f4a5b',
    name: 'Luis Gómez',
    cedulaLast4: '1204',
    company: 'Klima',
    role: ClaimableRole.STOREKEEPER,
    status: AccessStatus.ACTIVE,
    project: { id: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091', code: 'SOLE', name: 'Solé' },
    lastEvent: null,
    canReset: true,
    canRetire: true,
    canReinstate: false,
    canMove: false,
    hasLinkedEmail: false,
    linkedEmailMismatch: false,
    deletionRequestedAt: null,
    ...overrides,
  }
}
