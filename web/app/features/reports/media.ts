/**
 * What may be attached to a report. Shared by the phone, which decides what to
 * record and how small to make it, and the server, which refuses anything else.
 */
import { MediaKind } from '~/features/reports/types'

/**
 * Per file. Kept under the 4.5 MB request limit of the hosting platform; photos
 * are shrunk on the phone to a fraction of this before they are queued.
 */
export const MAX_MEDIA_BYTES = 4 * 1024 * 1024

/** Longest side of a stored photo, in pixels: readable on a monitor, light on mobile data. */
export const PHOTO_MAX_SIDE = 1600
export const PHOTO_QUALITY = 0.72
export const PHOTO_MIME = 'image/jpeg'

export const MAX_PHOTOS_PER_REPORT = 12
/** Why no more photos go into a report: said when one is refused, and on screen beside FOTO. */
export const PHOTOS_FULL_LINE = `Ya tienes ${MAX_PHOTOS_PER_REPORT} fotos, el máximo por reporte.`
/** Long enough to tell what happened, short enough to upload on a weak signal. */
export const MAX_VOICE_NOTE_SECONDS = 180

const EXTENSIONS: Record<MediaKind, Record<string, string>> = {
  [MediaKind.PHOTO]: {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  },
  // Android records webm, iOS records mp4; both play inline in Discord.
  [MediaKind.AUDIO]: {
    'audio/webm': 'webm',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
  },
}

/** `audio/webm;codecs=opus` → `audio/webm`. */
export function baseMime(mime: string): string {
  return (mime.split(';')[0] ?? '').trim().toLowerCase()
}

/** The file extension for an accepted type, or null when the type is not accepted. */
export function mediaExtension(kind: MediaKind, mime: string): string | null {
  return EXTENSIONS[kind][baseMime(mime)] ?? null
}

/** The first of these types that an audio file may have, without its parameters; '' when none. */
export function firstAudioMime(candidates: ReadonlyArray<string | undefined>): string {
  const accepted = candidates.find((mime) => mime && mediaExtension(MediaKind.AUDIO, mime) !== null)
  return accepted ? baseMime(accepted) : ''
}

/** The type a stored file is served as, from its extension; null for one never accepted. */
export function mediaMime(kind: MediaKind, extension: string): string | null {
  const found = Object.entries(EXTENSIONS[kind]).find(([, known]) => known === extension)
  return found ? found[0] : null
}

/** A photo or voice note about to be added to a report. */
interface CaptureCandidate {
  kind: MediaKind
  mime: string
  /** Bytes. */
  size: number
}

/**
 * Why a capture cannot go into the report, in words for the resident; null when
 * it can. Checked before it is added: the server refuses the whole report over
 * one bad file, and one bad file must not cost the resident everything else.
 */
export function captureProblem(capture: CaptureCandidate, photosSoFar: number): string | null {
  const isPhoto = capture.kind === MediaKind.PHOTO

  if (isPhoto && photosSoFar >= MAX_PHOTOS_PER_REPORT) {
    return PHOTOS_FULL_LINE
  }
  if (!mediaExtension(capture.kind, capture.mime)) {
    return isPhoto
      ? 'Esa foto no se pudo guardar. Toma otra con la cámara.'
      : 'Este teléfono grabó el audio de una forma que no podemos enviar. Escribe el reporte.'
  }
  if (capture.size <= 0) {
    return isPhoto ? 'La foto salió vacía. Toma otra.' : 'El audio salió vacío. Graba otra vez.'
  }
  if (capture.size > MAX_MEDIA_BYTES) {
    return isPhoto
      ? 'La foto pesa demasiado para enviarla. Toma otra.'
      : 'El audio pesa demasiado para enviarlo. Graba uno más corto.'
  }
  return null
}

/** Why the microphone did not open, as far as the browser says. */
export enum MicrophoneProblem {
  /** The person, or the phone's settings, said no. */
  DENIED = 'denegado',
  /** No microphone to open. */
  MISSING = 'sin_microfono',
  FAILED = 'fallo',
}

/** Reads the browser's error, which may arrive wrapped (an `AppError` keeps it as `cause`). */
export function microphoneProblemOf(err: unknown): MicrophoneProblem {
  const nameOf = (value: unknown): string | undefined =>
    value instanceof Error ? value.name : undefined
  const names = [nameOf(err), err instanceof Error ? nameOf(err.cause) : undefined]

  if (names.some((name) => name === 'NotAllowedError' || name === 'SecurityError')) {
    return MicrophoneProblem.DENIED
  }
  if (names.some((name) => name === 'NotFoundError')) return MicrophoneProblem.MISSING
  return MicrophoneProblem.FAILED
}
