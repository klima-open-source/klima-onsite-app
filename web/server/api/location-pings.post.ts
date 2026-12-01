import { z } from 'zod'
import { LocationPingSchema } from '~/features/reports/schemas'
import { saveLocationPings } from '~~/server/utils/reports-repository'
import { parseOrRefuse } from '~~/server/utils/request'

const MAX_PINGS = 50

const BodySchema = z.object({ pings: z.array(LocationPingSchema).min(1).max(MAX_PINGS) })

/** Positions the phone recorded when the app opened, saved for the coordinators' board. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const { pings } = parseOrRefuse(BodySchema, await readBody(event))

  return { saved: await saveLocationPings(event, pings) }
})
