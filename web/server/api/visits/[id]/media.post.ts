import { logger } from '~/core/logger'
import { correctedCapturedAt } from '~/features/reports/moments'
import { MAX_MEDIA_BYTES, baseMime } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'
import { hasAudioSignature, visitMediaExtension } from '~/features/visits/media'
import { VisitMediaUploadSchema } from '~/features/visits/schemas'
import { apiError } from '~~/server/utils/api-error'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
import { parseOrRefuse, requireIdParam } from '~~/server/utils/request'
import { saveVisitMedia } from '~~/server/utils/visits-repository'

enum Field {
  ID = 'id',
  KIND = 'kind',
  CAPTURED_AT = 'capturedAt',
  CLIENT_NOW = 'clientNow',
  DURATION = 'durationS',
  FILE = 'file',
}

/**
 * Attaches one photo or voice note to the report of a visit. One file per request, and the same
 * one sent again is no-op (the phone retries whenever an answer does not arrive).
 *
 * Where the phone is does not travel: no field of this request is read for it, and a photo is
 * rewritten here, before anything is stored, without its EXIF (GPS included) or any other
 * metadata (`photo-privacy.ts`). A photo that cannot be read as a JPEG is not stored, and the
 * answer is that one file's alone, and it is logged by id and size: the report goes on. What is
 * stored is exactly what is measured: its SHA-256 and size are computed over those bytes (the
 * photo after the rewrite), and the phone never sends them.
 */
export default defineEventHandler(async (event) => {
  event.context.requirePermission('visits:create')

  const visitId = requireIdParam(event)

  const parts = (await readMultipartFormData(event)) ?? []
  const text = (name: Field) => parts.find((part) => part.name === name)?.data.toString('utf8')
  const file = parts.find((part) => part.name === Field.FILE)

  const upload = parseOrRefuse(VisitMediaUploadSchema, {
    id: text(Field.ID),
    kind: text(Field.KIND),
    capturedAt: text(Field.CAPTURED_AT),
    clientNow: text(Field.CLIENT_NOW),
    durationS: text(Field.DURATION),
  })

  if (!file || file.data.length === 0) throw apiError('BAD_REQUEST', 'Falta el archivo.')
  if (file.data.length > MAX_MEDIA_BYTES) throw apiError('BAD_REQUEST', 'El archivo es demasiado grande.')

  // The type is checked against what a visit may carry, not trusted as sent: a photo is a JPEG, which
  // is what the phone makes and the one format whose metadata is rewritten here, and a voice note is
  // what the native app records (`features/visits/media.ts`).
  const mime = baseMime(file.type ?? '')
  const extension = visitMediaExtension(upload.kind, mime)
  const isPhoto = upload.kind === MediaKind.PHOTO
  if (!extension) {
    throw apiError('BAD_REQUEST', 'Este tipo de archivo no se puede adjuntar.')
  }

  let bytes = new Uint8Array(file.data)
  // A voice note must BE audio: a photo (its GPS with it) named .m4a is not one. Id, size and stage only.
  if (!isPhoto && !hasAudioSignature(extension, bytes)) {
    logger.error('visits', new Error(`Not audio (media ${upload.id}, ${bytes.length} bytes, stage signature)`))
    throw apiError('BAD_REQUEST', 'Ese archivo no es válido.')
  }
  if (isPhoto) {
    const clean = stripPhotoMetadata(bytes)
    if (clean === null) {
      // Which file and how big, never what is in it: a refusal that nobody could see is one nobody can explain.
      logger.error('visits', new Error(`Unreadable photo (media ${upload.id}, ${bytes.length} bytes, stage strip)`))
      throw apiError('BAD_REQUEST', 'Ese archivo no es válido.')
    }
    bytes = clean
  }

  const capturedAt =
    upload.capturedAt === undefined ? null : correctedCapturedAt(upload.capturedAt, upload.clientNow ?? null, new Date())

  await saveVisitMedia(event, visitId, {
    id: upload.id,
    kind: upload.kind,
    mime,
    extension,
    bytes,
    durationS: isPhoto ? null : (upload.durationS ?? null),
    capturedAt,
    clientCapturedAt: capturedAt === upload.capturedAt ? null : (upload.capturedAt ?? null),
  })

  setResponseStatus(event, 204)
  return null
})
