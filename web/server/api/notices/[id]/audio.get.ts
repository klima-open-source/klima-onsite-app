import { mediaMime } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'
import { apiError } from '~~/server/utils/api-error'
import { downloadNoticeAudio, findNoticeAudioPath } from '~~/server/utils/notices-repository'
import { requireIdParam } from '~~/server/utils/request'

/**
 * An office report's audio, for «Oír el audio». Read with the caller's own
 * session, twice over: the notice only shows its audio to its recipients, its
 * sender and the supervisors, and Storage hands the file to the same people.
 * Never a public link, never kept by a cache on the way, and always served as
 * the audio it was accepted as — never as something a browser would run.
 */
export default defineEventHandler(async (event): Promise<Blob> => {
  event.context.requirePermission('notices:read')

  const path = await findNoticeAudioPath(event, requireIdParam(event))
  if (!path) throw apiError('NOT_FOUND', 'Este aviso no tiene audio.')

  const audio = await downloadNoticeAudio(event, path)
  setResponseHeader(
    event,
    'content-type',
    mediaMime(MediaKind.AUDIO, path.slice(path.lastIndexOf('.') + 1)) ?? 'application/octet-stream',
  )
  setResponseHeader(event, 'cache-control', 'private, no-store')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  return audio
})
