import { MAX_MEDIA_BYTES, baseMime, mediaExtension } from '~/features/reports/media'
import { GeoPointSchema, MediaUploadSchema } from '~/features/reports/schemas'
import { apiError } from '~~/server/utils/api-error'
import { saveReportMedia } from '~~/server/utils/reports-repository'
import { parseOrRefuse, requireIdParam, requireUser } from '~~/server/utils/request'

/** A photo is never refused for its place: anything unreadable counts as no location. */
function parseLocation(raw: string | undefined) {
  try {
    const parsed = GeoPointSchema.safeParse(JSON.parse(raw ?? ''))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

enum Field {
  ID = 'id',
  KIND = 'kind',
  LOCATION = 'location',
  FILE = 'file',
}

/** Attaches one photo or voice note to a saved report. One file per request. */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('reports:create')

  const user = requireUser(event)
  const reportId = requireIdParam(event)

  const parts = (await readMultipartFormData(event)) ?? []
  const text = (name: Field) => parts.find((part) => part.name === name)?.data.toString('utf8')
  const file = parts.find((part) => part.name === Field.FILE)

  const upload = parseOrRefuse(MediaUploadSchema, { id: text(Field.ID), kind: text(Field.KIND) })

  if (!file || file.data.length === 0) throw apiError('BAD_REQUEST', 'Falta el archivo.')
  if (file.data.length > MAX_MEDIA_BYTES) {
    throw apiError('BAD_REQUEST', 'El archivo es demasiado grande.')
  }

  // The type is checked against what a report may carry, not trusted as sent.
  const mime = baseMime(file.type ?? '')
  const extension = mediaExtension(upload.kind, mime)
  if (!extension) throw apiError('BAD_REQUEST', 'Este tipo de archivo no se puede adjuntar.')

  await saveReportMedia(event, reportId, user.id, {
    id: upload.id,
    kind: upload.kind,
    mime,
    extension,
    location: parseLocation(text(Field.LOCATION)),
    data: new Blob([new Uint8Array(file.data)], { type: mime }),
  })

  setResponseStatus(event, 204)
  return null
})
