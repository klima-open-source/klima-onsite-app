/**
 * Shrinks a camera photo before it is queued. A phone camera produces 4–12 MB
 * per shot; on a rural connection that is the difference between a report that
 * uploads in seconds and one that never finishes.
 *
 * Browser-only.
 */
import { PHOTO_MAX_SIDE, PHOTO_MIME, PHOTO_QUALITY } from '~/features/reports/media'

/**
 * `from-image` applies the EXIF rotation, so portrait shots stay upright once
 * the metadata is dropped by the re-encode. Older iPhones reject the options
 * argument outright; they rotate by default, so the plain call is the fallback.
 */
async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return createImageBitmap(file)
  }
}

export async function compressPhoto(file: Blob): Promise<Blob> {
  const bitmap = await decode(file)

  try {
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)

    const context = canvas.getContext('2d')
    if (!context) throw new Error('No se pudo procesar la foto.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo procesar la foto.'))),
        PHOTO_MIME,
        PHOTO_QUALITY,
      )
    })
  } finally {
    bitmap.close()
  }
}
