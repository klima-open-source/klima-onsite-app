import { listVisitableFarms } from '~~/server/utils/visits-repository'

/**
 * The farms a technician may visit, with their points and radii, for the phone to keep:
 * it judges where it is against them, so what it holds must be fresh. The catalog has a
 * version (its ETag): the phone asks with `If-None-Match` and a catalog that has not
 * changed answers 304 with no body. Each answer is recorded by the database as a
 * download of that version.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const { version, farms } = await listVisitableFarms(event)
  const etag = `"${version}"`

  // The catalog depends on who asks (their zones, a demo account): never shared, always revalidated.
  setResponseHeader(event, 'ETag', etag)
  setResponseHeader(event, 'Cache-Control', 'private, no-cache')
  setResponseHeader(event, 'Vary', 'Authorization, Cookie')

  const known = getRequestHeader(event, 'if-none-match')
  if (known !== undefined && known.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag)) {
    setResponseStatus(event, 304)
    return null
  }

  return farms
})
