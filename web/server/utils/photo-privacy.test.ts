import { describe, expect, it } from 'vitest'
import { PHOTO_WITH_GPS as WITH_GPS } from '~~/server/utils/fixtures/photo-with-gps'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'

const TEXT = new TextEncoder()
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

interface Segment {
  marker: number
  start: number
  end: number
}

/** The marker segments of a file up to its first scan. */
function segmentsOf(bytes: Uint8Array): Segment[] {
  const segments: Segment[] = []
  let at = 2
  while (at < bytes.length) {
    expect(bytes[at]).toBe(0xff)
    const marker = bytes[at + 1] as number
    const length = ((bytes[at + 2] as number) << 8) | (bytes[at + 3] as number)
    segments.push({ marker, start: at, end: at + 2 + length })
    if (marker === 0xda) break
    at += 2 + length
  }
  return segments
}

/** Every tag of every directory of the EXIF blocks of a file, as the ids a reader would find. */
function exifTags(bytes: Uint8Array): { tags: number[]; orientation: number | null; hasGpsDirectory: boolean } {
  const tags: number[] = []
  let orientation: number | null = null
  let hasGpsDirectory = false
  for (const segment of segmentsOf(bytes).filter((s) => s.marker === 0xe1)) {
    const payload = bytes.subarray(segment.start + 4, segment.end)
    if (text(payload.subarray(0, 4)) !== 'Exif') continue
    const tiff = payload.subarray(6)
    const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
    const little = view.getUint16(0) === 0x4949
    const walk = (offset: number) => {
      const count = view.getUint16(offset, little)
      for (let entry = 0; entry < count; entry++) {
        const at = offset + 2 + entry * 12
        const tag = view.getUint16(at, little)
        tags.push(tag)
        if (tag === 0x0112) orientation = view.getUint16(at + 8, little)
        if (tag === 0x8825) {
          hasGpsDirectory = true
          walk(view.getUint32(at + 8, little))
        }
      }
    }
    walk(view.getUint32(4, little))
  }
  return { tags, orientation, hasGpsDirectory }
}

/** The file with one more segment where a writer puts one: right after the JFIF header, or the start of image. */
function withSegment(bytes: Uint8Array, marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2
  const jfif = bytes[2] === 0xff && bytes[3] === 0xe0 ? 2 + 2 + (((bytes[4] as number) << 8) | (bytes[5] as number)) : 2
  return Uint8Array.from([
    ...bytes.subarray(0, jfif), 0xff, marker, length >> 8, length & 0xff, ...payload, ...bytes.subarray(jfif),
  ])
}

const scanOf = (bytes: Uint8Array) => bytes.subarray(segmentsOf(bytes).at(-1)?.start)

describe('the fixture', () => {
  it('has a position, a make, a model and a date, as a phone writes them', () => {
    const { tags, orientation, hasGpsDirectory } = exifTags(WITH_GPS)

    expect(hasGpsDirectory).toBe(true)
    expect(tags).toEqual(expect.arrayContaining([0x010f, 0x0110, 0x0132, 0x8825, 0x0001, 0x0002, 0x0003, 0x0004, 0x0006]))
    expect(orientation).toBe(6)
    expect(text(WITH_GPS)).toContain('SM-A546E')
  })
})

describe('stripPhotoMetadata', () => {
  it('a photo with GPS in its EXIF is stored without it, keeping the picture and its orientation', () => {
    const clean = stripPhotoMetadata(WITH_GPS)
    if (clean === null) throw new Error('the photo was not read')

    const { tags, orientation, hasGpsDirectory } = exifTags(clean)
    expect(hasGpsDirectory).toBe(false)
    expect(tags).toEqual([0x0112])
    expect(orientation).toBe(6)
    // None of what the phone wrote about itself or the moment is left, in any form.
    for (const left of ['SM-A546E', 'Samsung', '2026:12:02']) expect(text(clean)).not.toContain(left)
    // The picture is the same bytes: the tables, the frame and the scan, to the last one.
    expect(scanOf(clean)).toEqual(scanOf(WITH_GPS))
    expect(clean.length).toBeLessThan(WITH_GPS.length)
    expect([...clean.subarray(-2)]).toEqual([0xff, 0xd9])
  })

  it('leaves no GPS, XMP, IPTC, comment or second picture, whatever order they come in', () => {
    const xmp = TEXT.encode(
      'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description exif:GPSLatitude="9,30.7404N" exif:GPSLongitude="74,29.9256W"/></x:xmpmeta>',
    )
    const iptc = TEXT.encode('Photoshop 3.0\0' + '8BIM\x04\x04City=Magangué;Sublocation=Granja 0054')
    const comment = TEXT.encode('tomada en 9.51234, -74.49876')
    const makers = TEXT.encode('FLIR\0GPS=9.5,-74.5')

    let dirty: Uint8Array = WITH_GPS
    for (const [marker, payload] of [[0xe1, xmp], [0xed, iptc], [0xfe, comment], [0xe5, makers], [0xe2, TEXT.encode('MPF\0xxxx')]] as const) {
      dirty = withSegment(dirty, marker, payload)
    }
    // A second picture with its own GPS after the first one: a motion photo, a depth map.
    const withTrailer = Uint8Array.from([...dirty, ...WITH_GPS, ...TEXT.encode('trailer 9.51234')])

    const clean = stripPhotoMetadata(withTrailer)
    expect(clean).toEqual(stripPhotoMetadata(WITH_GPS))
    expect(text(clean ?? new Uint8Array())).not.toMatch(/GPS|xmp|Photoshop|Magangué|9\.5|74\.4|trailer|MPF|FLIR/)
  })

  it('keeps what draws the picture and nothing else: JFIF, ICC and Adobe stay, thumbnails do not', () => {
    const icc = Uint8Array.from([...TEXT.encode('ICC_PROFILE\0'), 1, 1, 0, 0, 0, 0])
    const adobe = TEXT.encode('Adobe\0\x64\0\0\0\0\x01')
    const jfxx = TEXT.encode('JFXX\0\x10thumbnail')
    let file = withSegment(WITH_GPS, 0xe2, icc)
    file = withSegment(file, 0xee, adobe)
    file = withSegment(file, 0xe0, jfxx)

    const clean = stripPhotoMetadata(file)
    if (clean === null) throw new Error('the photo was not read')
    const markers = segmentsOf(clean).map((segment) => segment.marker)

    expect(markers.slice(0, 2)).toEqual([0xe0, 0xe1])
    expect(markers).toContain(0xe2)
    expect(markers).toContain(0xee)
    expect(text(clean)).not.toContain('JFXX')
    expect(markers.filter((marker) => marker === 0xe0)).toHaveLength(1)
  })

  it('a photo with no metadata comes out as it went in, and stripping twice changes nothing', () => {
    const clean = stripPhotoMetadata(WITH_GPS)
    if (clean === null) throw new Error('the photo was not read')

    expect(stripPhotoMetadata(clean)).toEqual(clean)
    expect(segmentsOf(clean).some((segment) => segment.marker === 0xe1)).toBe(true) // the orientation, kept
    const upright = stripPhotoMetadata(withSegment(scanOnlyJpeg(), 0xe1, new Uint8Array()))
    expect(upright).toEqual(scanOnlyJpeg())
  })

  it('reads the orientation of a little-endian block, and drops one that is not 1 to 8', () => {
    const exif = (orientation: number) =>
      Uint8Array.from([
        ...TEXT.encode('Exif\0\0'), 0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x02, 0x00,
        0x0f, 0x01, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00, // Make
        0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
      ])

    const three = stripPhotoMetadata(withSegment(scanOnlyJpeg(), 0xe1, exif(3)))
    expect(exifTags(three ?? new Uint8Array())).toMatchObject({ tags: [0x0112], orientation: 3 })
    const nine = stripPhotoMetadata(withSegment(scanOnlyJpeg(), 0xe1, exif(9)))
    expect(exifTags(nine ?? new Uint8Array()).tags).toEqual([])
    expect(nine).toEqual(scanOnlyJpeg())
  })

  it('a broken EXIF block never stops the photo: it is just dropped', () => {
    const broken = Uint8Array.from([...TEXT.encode('Exif\0\0'), 0x4d, 0x4d, 0x00, 0x2a, 0xff, 0xff, 0xff, 0xff])
    expect(stripPhotoMetadata(withSegment(scanOnlyJpeg(), 0xe1, broken))).toEqual(scanOnlyJpeg())
  })

  it('keeps the scan whole, with its stuffed bytes and restart markers, up to the first end of image', () => {
    const jpeg = scanOnlyJpeg([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xff, 0x00, 0x78])
    const withTail = Uint8Array.from([...jpeg, 0xff, 0xd8, 0xff, 0xe1, 0x00, 0x04, 0x01, 0x02, 0xff, 0xd9])

    expect(stripPhotoMetadata(withTail)).toEqual(jpeg)
  })

  it('reads a picture of several scans (progressive): the tables between them stay', () => {
    const table = [0xff, 0xc4, 0x00, 0x04, 0x00, 0x01]
    const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]
    const frame = [0xff, 0xc2, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00]
    const progressive = Uint8Array.from([
      0xff, 0xd8, ...frame, ...sos, 0xaa, 0xbb, ...table, ...sos, 0xcc, 0xff, 0xd9,
    ])
    const dirty = withSegment(progressive, 0xe1, TEXT.encode('Exif\0\0GPS'))

    expect(stripPhotoMetadata(dirty)).toEqual(progressive)
  })

  it('a file of a great many segments is refused fast, never a crash: a real photo has a few dozen', () => {
    const table = [0xff, 0xdb, 0x00, 0x02]
    const many = (count: number) => {
      const base = scanOnlyJpeg()
      const tables = Uint8Array.from({ length: count * table.length }, (_, index) => table[index % table.length] as number)
      return Uint8Array.from([...base.subarray(0, 2), ...tables, ...base.subarray(2)])
    }

    // 200 000 empty tables are 800 KB, under the size limit, and used to throw a RangeError.
    expect(stripPhotoMetadata(many(200_000))).toBeNull()
    expect(stripPhotoMetadata(many(4_097))).toBeNull()
    expect(stripPhotoMetadata(many(100))).not.toBeNull()
  })

  it('what is not a JPEG that can be read to its end is not stored', () => {
    const whole = scanOnlyJpeg()
    const cases: Array<[string, Uint8Array]> = [
      ['nothing', new Uint8Array()],
      ['a PNG', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])],
      ['a start with no image', Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])],
      ['a cut before the end', whole.subarray(0, whole.length - 2)],
      ['a cut inside a segment', whole.subarray(0, 8)],
      ['a segment longer than the file', Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 3])],
      ['a segment with no length', Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, 0xff, 0xd9])],
      ['bytes where a marker should be', Uint8Array.from([0xff, 0xd8, 0x12, 0x34, 0x56, 0x78])],
      ['a scan before any frame', Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9])],
    ]
    for (const [name, bytes] of cases) expect(stripPhotoMetadata(bytes), name).toBeNull()
  })
})

/** The smallest structure of a JPEG: a frame, a scan with some data, the end. Not for drawing; for reading. */
function scanOnlyJpeg(data: number[] = [0xab, 0xcd]): Uint8Array {
  return Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    ...data,
    0xff, 0xd9,
  ])
}
