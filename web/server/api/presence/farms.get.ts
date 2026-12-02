import { listPresenceFarms } from '~~/server/utils/presence-repository'

/**
 * The farms a person's phone watches to tell when it enters one: every active farm with a point, in works or
 * in operation, with its radius, and its name only where she has a link to it — only for a person the record
 * is for (a technician with his terms; anyone else with a text that covers everyone's record). To anyone else
 * the database answers no farm, and so does this: an empty list, with its version, never an error. The phone
 * judges where it is against them inside itself; nothing about where it is ever comes back. The catalog has a
 * version (its ETag): the phone asks with `If-None-Match` and a catalog that has not changed answers 304 with
 * no body.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('presence:write')

  const { version, farms } = await listPresenceFarms(event)
  const etag = `"${version}"`

  // The names depend on who asks: never shared, always revalidated.
  setResponseHeader(event, 'ETag', etag)
  setResponseHeader(event, 'Cache-Control', 'private, no-cache')
  setResponseHeader(event, 'Vary', 'Authorization, Cookie')

  const known = getRequestHeader(event, 'if-none-match')
  if (
    known !== undefined &&
    known.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag)
  ) {
    setResponseStatus(event, 304)
    return null
  }

  return farms
})
