import { describe, expect, it } from 'vitest'
import { normalizeError } from '~/core/errors'
import { MediaKind } from '~/features/reports/types'
import {
  captureProblem,
  firstAudioMime,
  MAX_MEDIA_BYTES,
  MAX_PHOTOS_PER_REPORT,
  mediaExtension,
  mediaMime,
  MicrophoneProblem,
  microphoneProblemOf,
  PHOTO_MIME,
} from './media'

describe('mediaExtension', () => {
  it('accepts what phones actually record', () => {
    expect(mediaExtension(MediaKind.PHOTO, 'image/jpeg')).toBe('jpg')
    // Android and iOS name their recordings differently, codec suffix included.
    expect(mediaExtension(MediaKind.AUDIO, 'audio/webm;codecs=opus')).toBe('webm')
    expect(mediaExtension(MediaKind.AUDIO, 'audio/mp4')).toBe('m4a')
    expect(mediaExtension(MediaKind.AUDIO, 'audio/mp4;codecs=mp4a.40.2')).toBe('m4a')
  })

  it('refuses anything that is not a photo or a voice note', () => {
    expect(mediaExtension(MediaKind.PHOTO, 'application/pdf')).toBeNull()
    expect(mediaExtension(MediaKind.PHOTO, 'image/svg+xml')).toBeNull()
    expect(mediaExtension(MediaKind.AUDIO, 'video/mp4')).toBeNull()
  })

  it('does not let a file pass as the other kind', () => {
    // The kind decides how the file is shown; a mismatch is a malformed upload.
    expect(mediaExtension(MediaKind.PHOTO, 'audio/webm')).toBeNull()
    expect(mediaExtension(MediaKind.AUDIO, 'image/jpeg')).toBeNull()
  })
})

describe('mediaMime', () => {
  it('serves a stored file as the type it was accepted as, and nothing else', () => {
    expect(mediaMime(MediaKind.AUDIO, 'webm')).toBe('audio/webm')
    expect(mediaMime(MediaKind.AUDIO, 'm4a')).toBe('audio/mp4')
    expect(mediaMime(MediaKind.AUDIO, 'ogg')).toBe('audio/ogg')
    expect(mediaMime(MediaKind.AUDIO, 'html')).toBeNull()
    expect(mediaMime(MediaKind.AUDIO, 'jpg')).toBeNull()
  })
})

describe('captureProblem', () => {
  const photo = { kind: MediaKind.PHOTO, mime: PHOTO_MIME, size: 300_000 }
  const audio = { kind: MediaKind.AUDIO, mime: 'audio/webm;codecs=opus', size: 200_000 }

  it('lets a normal photo or voice note through', () => {
    expect(captureProblem(photo, 0)).toBeNull()
    expect(captureProblem(audio, MAX_PHOTOS_PER_REPORT)).toBeNull()
  })

  it('refuses a photo past the maximum per report, and says the maximum', () => {
    expect(captureProblem(photo, MAX_PHOTOS_PER_REPORT)).toContain(String(MAX_PHOTOS_PER_REPORT))
    expect(captureProblem(photo, MAX_PHOTOS_PER_REPORT - 1)).toBeNull()
  })

  it('refuses a type the server would refuse', () => {
    expect(captureProblem({ ...photo, mime: 'image/heic' }, 0)).toMatch(/foto/)
    expect(captureProblem({ ...audio, mime: 'video/mp4' }, 0)).toMatch(/audio/)
  })

  it('refuses an empty file and one over the size limit', () => {
    expect(captureProblem({ ...audio, size: 0 }, 0)).toMatch(/vacío/)
    expect(captureProblem({ ...photo, size: MAX_MEDIA_BYTES + 1 }, 0)).toMatch(/pesa/)
    expect(captureProblem({ ...photo, size: MAX_MEDIA_BYTES }, 0)).toBeNull()
  })
})

describe('microphoneProblemOf', () => {
  const browserError = (name: string) => Object.assign(new Error('x'), { name })

  it('tells a refused permission from a missing microphone', () => {
    expect(microphoneProblemOf(browserError('NotAllowedError'))).toBe(MicrophoneProblem.DENIED)
    expect(microphoneProblemOf(browserError('NotFoundError'))).toBe(MicrophoneProblem.MISSING)
    expect(microphoneProblemOf(browserError('NotReadableError'))).toBe(MicrophoneProblem.FAILED)
    expect(microphoneProblemOf('nada')).toBe(MicrophoneProblem.FAILED)
  })

  it('looks inside an error that wraps the browser one', () => {
    const wrapped = normalizeError(browserError('NotAllowedError'))
    expect(microphoneProblemOf(wrapped)).toBe(MicrophoneProblem.DENIED)
  })
})

describe('firstAudioMime', () => {
  it('takes the first type we accept, without its parameters', () => {
    expect(firstAudioMime(['audio/webm;codecs=opus', 'audio/mp4'])).toBe('audio/webm')
  })

  it('skips an empty or unaccepted type', () => {
    expect(firstAudioMime(['', 'video/webm', undefined, 'audio/mp4'])).toBe('audio/mp4')
  })

  it('is empty when none is accepted', () => {
    expect(firstAudioMime(['video/webm', undefined])).toBe('')
  })
})
