import { ClaimSchema } from '~/features/auth/schemas'
import { respondToClaim } from '~~/server/utils/claim-outcome'
import { cedulaDigest } from '~~/server/utils/cedula'
import { submitClaim } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson, requireUser } from '~~/server/utils/request'

/**
 * A phone's account says who it is: a cédula, a name, a company, the role it says it has, the project (the place's
 * id, the project's code, or both) and the consent text it accepted. Nothing is decided here: the claim waits for
 * the people the database lets approve it.
 *
 * It asks for no permission, on purpose: the account has no role, so it holds none, and this is how it gets one.
 * What it does need is a session (the claim is that account's). It is listed in `AUTH_SESSION_ROUTES` so that the
 * session is resolved though the route sits under `/api/auth`.
 *
 * The cédula goes as far as `cedulaDigest` and no further. Every well-formed claim reaches the database, once and
 * in the same way, before anything is decided: the outcome comes from there, and the answer for it from one table
 * (`respondToClaim`), 204 with no body for a claim received whatever the database knows of the cédula.
 */
export default defineEventHandler(async (event): Promise<null> => {
  requireUser(event)
  requireJson(event)
  const claim = parseOrRefuse(ClaimSchema, await readBody(event))
  const { digest, last4 } = cedulaDigest(event, claim.cedula)

  const outcome = await submitClaim(event, {
    cedulaDigest: digest,
    cedulaLast4: last4,
    name: claim.name,
    company: claim.company,
    role: claim.role,
    consentVersion: claim.consentVersion,
    solarversoId: claim.solarversoId,
    code: claim.code,
  })

  respondToClaim(outcome)
  setResponseStatus(event, 204)
  return null
})
