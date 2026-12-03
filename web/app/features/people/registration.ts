import type { NewPerson, ClaimableRole  } from '~/features/people/types'
import { normalizeCedula } from '~/features/auth/cedula'

const MIN_NAME_LENGTH = 3
const MAX_NAME_LENGTH = 120
const MAX_COMPANY_LENGTH = 80

/** The form of «Registrar persona» as it is typed: nothing is checked until the person asks to continue. */
export interface RegistrationForm {
  cedula: string
  name: string
  company: string
  role: ClaimableRole
  projectId: string | null
}

export enum RegistrationField {
  CEDULA = 'cedula',
  NAME = 'name',
  COMPANY = 'company',
  PROJECT = 'project',
}

/** The fields that cannot be sent yet. The server checks all of it again and is the one that decides. */
export function registrationProblems(form: RegistrationForm): RegistrationField[] {
  const problems: RegistrationField[] = []
  if (normalizeCedula(form.cedula) === null) problems.push(RegistrationField.CEDULA)
  const name = form.name.trim()
  if (name.length < MIN_NAME_LENGTH || name.length > MAX_NAME_LENGTH) problems.push(RegistrationField.NAME)
  const company = form.company.trim()
  if (company.length < 1 || company.length > MAX_COMPANY_LENGTH) problems.push(RegistrationField.COMPANY)
  if (!form.projectId) problems.push(RegistrationField.PROJECT)
  return problems
}

/** What is sent, with the cédula as the number it will be known by; null while any field has a problem. */
export function toNewPerson(form: RegistrationForm): NewPerson | null {
  const cedula = normalizeCedula(form.cedula)
  if (cedula === null || !form.projectId || registrationProblems(form).length > 0) return null
  return {
    projectId: form.projectId,
    cedula,
    name: form.name.trim(),
    company: form.company.trim(),
    role: form.role,
  }
}
