/**
 * The photo of a multipart request for «Foto del día»: read, checked and rewritten without metadata before anything
 * is stored. Where the phone was never travels with a frame, and a photo is rewritten here whatever the phone sent
 * (`photo-privacy.ts`); one that cannot be read as a JPEG is refused, and logged by size only.
 */
import type { H3Event } from 'h3'
import { logger } from '~/core/logger'
import { PhotoRefusal } from '~/features/fotograma/rules'
import { baseMime, MAX_MEDIA_BYTES, PHOTO_MIME } from '~/features/reports/media'
import { apiError } from '~~/server/utils/api-error'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'

/** A photo the server cannot keep is refused for good, and the phone is told so by this reason. */
const INVALID = { reason: PhotoRefusal.INVALID_PHOTO }

export interface PhotoUpload {
  /** The text field of that name, as sent. */
  text: (name: string) => string | undefined
  /** The JPEG, without EXIF, XMP or anything else that is not the picture. */
  photo: Uint8Array<ArrayBuffer>
}

export async function readPhotoUpload(event: H3Event, fileField: string): Promise<PhotoUpload> {
  const parts = (await readMultipartFormData(event)) ?? []
  const file = parts.find((part) => part.name === fileField)

  if (!file || file.data.length === 0) throw apiError('BAD_REQUEST', 'Falta la foto.')
  if (file.data.length > MAX_MEDIA_BYTES) throw apiError('BAD_REQUEST', 'La foto es demasiado grande.', undefined, INVALID)
  if (baseMime(file.type ?? '') !== PHOTO_MIME) throw apiError('BAD_REQUEST', 'La foto debe ser un JPEG.', undefined, INVALID)

  const photo = stripPhotoMetadata(new Uint8Array(file.data))
  if (photo === null) {
    logger.error('photos', new Error(`Unreadable photo (${file.data.length} bytes, stage strip)`))
    throw apiError('BAD_REQUEST', 'Esa foto no es válida.', undefined, INVALID)
  }
  return { text: (name) => parts.find((part) => part.name === name)?.data.toString('utf8'), photo }
}
