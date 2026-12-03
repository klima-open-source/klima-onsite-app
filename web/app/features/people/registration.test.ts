import { describe, expect, it } from 'vitest'
import { registrationProblems, toNewPerson } from '~/features/people/registration'
import type { RegistrationForm } from '~/features/people/registration'
import { ClaimableRole } from '~/features/people/types'

const FORM: RegistrationForm = {
  cedula: '1.234.567',
  name: '  Juan Pérez ',
  company: ' Klima ',
  role: ClaimableRole.STOREKEEPER,
  projectId: '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091',
}

describe('registration', () => {
  it('sends the cédula as the shared rule normalises it and the text trimmed', () => {
    expect(toNewPerson(FORM)).toEqual({
      projectId: FORM.projectId,
      cedula: '1234567',
      name: 'Juan Pérez',
      company: 'Klima',
      role: ClaimableRole.STOREKEEPER,
    })
  })

  it('names every field that cannot be sent', () => {
    expect(
      registrationProblems({ ...FORM, cedula: 'E123', name: 'Ab', company: ' ', projectId: null }),
    ).toEqual(['cedula', 'name', 'company', 'project'])
  })

  it('sends nothing while a field has a problem', () => {
    expect(toNewPerson({ ...FORM, cedula: '12' })).toBeNull()
    expect(toNewPerson({ ...FORM, projectId: null })).toBeNull()
  })
})
