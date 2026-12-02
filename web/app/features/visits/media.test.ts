import { describe, expect, it } from 'vitest'
import { MediaKind } from '~/features/reports/types'
import { hasAudioSignature, visitMediaExtension, visitMediaMime } from '~/features/visits/media'

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0))
/** An MP4-family file as it begins: the size of its `ftyp` box, `ftyp`, the major brand, then a little more. */
const mp4 = (brand: string) => Uint8Array.from([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii(brand), 0, 0, 0, 0, ...ascii('isom')])

describe('hasAudioSignature', () => {
  it('a table of real-looking headers: only the audio of the two formats passes', () => {
    const table: Array<[string, string, Uint8Array, boolean]> = [
      ['webm', 'webm', Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]), true],
      ['m4a', 'iPhone m4a', mp4('M4A '), true],
      ['m4a', 'm4b', mp4('M4B '), true],
      ['m4a', 'mp42', mp4('mp42'), true],
      ['m4a', 'mp41', mp4('mp41'), true],
      ['m4a', 'isom', mp4('isom'), true],
      ['m4a', 'iso2', mp4('iso2'), true],
      ['m4a', 'HEIC photo', mp4('heic'), false],
      ['m4a', 'HEIC sequence', mp4('heix'), false],
      ['m4a', 'HEIF', mp4('mif1'), false],
      ['m4a', 'AVIF', mp4('avif'), false],
      ['m4a', 'QuickTime', mp4('qt  '), false],
      ['m4a', 'JPEG', Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 0x30, ...ascii('Exif'), 0, 0, 0, 0]), false],
      ['m4a', 'PNG', Uint8Array.from([0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]), false],
      ['webm', 'PNG as webm', Uint8Array.from([0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a]), false],
      ['m4a', 'WebP', Uint8Array.from([...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8 ')]), false],
      ['webm', 'a JPEG as webm', Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), false],
      ['m4a', 'a webm as m4a', Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0, 0, 0]), false],
      ['m4a', 'truncated before the brand', Uint8Array.from([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii('M4A')]), false],
      ['webm', 'truncated', Uint8Array.from([0x1a, 0x45, 0xdf]), false],
      ['m4a', 'empty', new Uint8Array(), false],
      ['webm', 'empty', new Uint8Array(), false],
      ['mp3', 'an extension that is not a format of a visit', mp4('M4A '), false],
    ]
    for (const [extension, name, bytes, expected] of table) {
      expect(hasAudioSignature(extension, bytes), `${name} as .${extension}`).toBe(expected)
    }
  })
})

describe('what a file of a visit may be', () => {
  it('a photo is a JPEG; a voice note is mp4 (.m4a) or webm; nothing else is', () => {
    expect(visitMediaExtension(MediaKind.PHOTO, 'image/jpeg')).toBe('jpg')
    expect(visitMediaExtension(MediaKind.AUDIO, 'audio/webm;codecs=opus')).toBe('webm')
    expect(visitMediaExtension(MediaKind.AUDIO, 'audio/mp4')).toBe('m4a')
    for (const mime of ['audio/ogg', 'audio/mpeg', 'audio/wav', 'image/png', 'image/webp', 'image/jpeg']) {
      expect(visitMediaExtension(MediaKind.AUDIO, mime), mime).toBeNull()
    }
    expect(visitMediaExtension(MediaKind.PHOTO, 'image/png')).toBeNull()
    expect(visitMediaMime(MediaKind.AUDIO, 'm4a')).toBe('audio/mp4')
    expect(visitMediaMime(MediaKind.AUDIO, 'mp3')).toBeNull()
    expect(visitMediaMime(MediaKind.PHOTO, 'jpg')).toBe('image/jpeg')
    expect(visitMediaMime(MediaKind.PHOTO, 'png')).toBeNull()
  })
})
