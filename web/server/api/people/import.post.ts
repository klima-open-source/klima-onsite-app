import type { ImportReport } from '~/features/people/types'
import { ImportSchema } from '~/features/people/schemas'
import { tryCedulaDigest } from '~~/server/utils/cedula'
import { requirePepperCanary } from '~~/server/utils/pepper-canary'
import { registerPeopleBulk } from '~~/server/utils/people-repository'
import { parseOrRefuse, requireJson } from '~~/server/utils/request'

/**
 * The office's import of the company's staff list: up to 300 rows of cédula, name, company, role (already mapped from
 * the job title) and, optionally, a project. Each row gets the same normalisation and the same HMAC as registering one,
 * and the same rules and audit in the database — which also says «only the office» to a resident, though she holds
 * `people:register`. NO key is issued: they are given one by one, with `reset-access`, when they are handed over, so no
 * list of keys ever exists. One bad row never rejects the batch: the answer is one outcome per row, in order, with its
 * place and nothing of what was in it. Importing the same list again creates nothing new.
 */
export default defineEventHandler(async (event): Promise<ImportReport> => {
  event.context.requirePermission('people:register')

  requireJson(event)
  const { rows } = parseOrRefuse(ImportSchema, await readBody(event))
  await requirePepperCanary(event)

  const results = await registerPeopleBulk(
    event,
    rows.map((row) => {
      const cedula = tryCedulaDigest(event, row.cedula)
      return {
        cedulaDigest: cedula?.digest ?? null,
        cedulaLast4: cedula?.last4 ?? null,
        name: row.name,
        company: row.company,
        role: row.role,
        projectId: row.projectId,
        email: row.email,
      }
    }),
  )

  return { results }
})
