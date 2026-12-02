/**
 * What a file of a visit may be, narrower than what a resident's report takes: the photo is always a
 * JPEG (rewritten without metadata by the server) and a voice note is one of the two formats the
 * native app records, `audio/mp4` (`.m4a`, iPhone) and `audio/webm` (`.webm`, Android). The database
 * (`om_media_consistent`) and the bucket (`visit-media`) copy this list; a test keeps them in step.
 *
 * A type and an extension are only what a file SAYS it is. A voice note is also checked for the
 * signature of its container (`hasAudioSignature`): the bytes of a phone photo (HEIC, with its GPS)
 * recorded as `.m4a` are not audio, and are neither accepted nor posted.
 */
import { baseMime, PHOTO_MIME } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'

const PHOTO_EXTENSION = 'jpg'

const AUDIO_EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
}

/** Every type a file of a visit may have. */
export const VISIT_MEDIA_MIMES: readonly string[] = [PHOTO_MIME, ...Object.keys(AUDIO_EXTENSIONS)]

/** The extension for an accepted type of a visit's file, or null when it is not one. */
export function visitMediaExtension(kind: MediaKind, mime: string): string | null {
  const base = baseMime(mime)
  if (kind === MediaKind.PHOTO) return base === PHOTO_MIME ? PHOTO_EXTENSION : null
  return AUDIO_EXTENSIONS[base] ?? null
}

/** The type a visit's file is served as, from its extension; null for one never accepted. */
export function visitMediaMime(kind: MediaKind, extension: string): string | null {
  if (kind === MediaKind.PHOTO) return extension === PHOTO_EXTENSION ? PHOTO_MIME : null
  return Object.entries(AUDIO_EXTENSIONS).find(([, known]) => known === extension)?.[0] ?? null
}

const WEBM_SIGNATURE = [0x1a, 0x45, 0xdf, 0xa3]
/** The major brands of an MP4 audio file; `heic`, `heix`, `mif1`, `avif` and `qt  ` are not among them. */
const M4A_BRANDS = ['M4A ', 'M4B ', 'mp42', 'mp41', 'isom', 'iso2']
const FTYP_AT = 4

function asciiAt(bytes: Uint8Array, from: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(from, from + length))
}

/** Whether the bytes begin as the container of this extension does: a WebM (EBML) or an MP4 audio file. */
export function hasAudioSignature(extension: string, bytes: Uint8Array): boolean {
  if (extension === 'webm') return WEBM_SIGNATURE.every((byte, index) => bytes[index] === byte)
  if (extension === 'm4a') {
    return (
      bytes.length >= FTYP_AT + 8 &&
      asciiAt(bytes, FTYP_AT, 4) === 'ftyp' &&
      M4A_BRANDS.includes(asciiAt(bytes, FTYP_AT + 4, 4))
    )
  }
  return false
}
