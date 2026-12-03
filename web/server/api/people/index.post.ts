import type { RegisteredPerson } from '~/features/people/types'
import { RegisterSchema } from '~/features/people/schemas'
import { cedulaDigest } from '~~/server/utils/cedula'
import { noStore } from '~~/server/utils/native-client'
import { registerPerson } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * Registers a worker — where she works, her cédula, her name, her company and her role — and answers her one-time
 * key, ONCE: the one who registers her hands it over in person. The server does not keep it, log it or cache it. The
 * database decides who may register whom (the office the three field roles anywhere, a resident only a storekeeper of
 * her own project) and answers `ya_registrada` for a cédula that already is a person, with where only for the office.
 * The cédula goes as far as `cedulaDigest` and no further.
 */
export default defineEventHandler(async (event): Promise<RegisteredPerson> => {
  event.context.requirePermission('people:register')

  requireJson(event)
  const body = parseOrRefuse(RegisterSchema, await readBody(event))
  const { digest, last4 } = cedulaDigest(event, body.cedula)

  const registered = await registerPerson(event, {
    projectId: body.projectId,
    cedulaDigest: digest,
    cedulaLast4: last4,
    name: body.name,
    company: body.company,
    role: body.role,
  })

  noStore(event)
  return registered
})
