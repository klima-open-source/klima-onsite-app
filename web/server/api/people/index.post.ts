import type { RegisteredAccess } from '~/features/people/types'
import { RegisterSchema } from '~/features/people/schemas'
import { UserRole } from '~/types/user'
import { conflictError } from '~~/server/utils/api-error'
import { newActivationKey } from '~~/server/utils/activation-key'
import { cedulaDigest, credentialMac, SecretKind } from '~~/server/utils/cedula'
import { noStore } from '~~/server/utils/native-client'
import { requirePepperCanary } from '~~/server/utils/pepper-canary'
import { registerPerson } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson, requireUser } from '~~/server/utils/request'

/**
 * Registers a worker — where she works, her cédula, her name, her company and her role — and answers her row and her
 * one-time key, ONCE: the one who registers her hands it over in person. The server does not keep it, log it or cache
 * it. The database decides who may register whom (the office the three field roles anywhere, a resident only a
 * storekeeper of her own project). A cédula that already is a person is a 409 that says so — and where, only for the
 * office or for the resident's own project — with no key. The cédula goes as far as `cedulaDigest` and no further.
 */
export default defineEventHandler(async (event): Promise<RegisteredAccess> => {
  event.context.requirePermission('people:register')

  requireJson(event)
  const body = parseOrRefuse(RegisterSchema, await readBody(event))
  const { digest, last4 } = cedulaDigest(event, body.cedula)
  await requirePepperCanary(event)

  // The server makes the key and the database only ever sees its digest: the key is in this answer and nowhere else.
  const activationKey = newActivationKey()
  const registration = await registerPerson(event, {
    projectId: body.projectId,
    cedulaDigest: digest,
    cedulaLast4: last4,
    name: body.name,
    company: body.company,
    role: body.role,
    keyMac: credentialMac(event, SecretKind.KEY, activationKey),
    callerIsOffice: requireUser(event).role === UserRole.ADMIN,
  })

  if ('already' in registration) {
    const { personId, projectName, status } = registration.already
    throw conflictError(
      projectName === null
        ? 'Esa cédula ya está registrada.'
        : `Esa cédula ya está registrada en ${projectName}.`,
      { outcome: 'ya_registrada', personId, projectName, status },
    )
  }

  noStore(event)
  return { activationKey, person: registration.registered.person }
})
