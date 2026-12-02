/**
 * What a photo of a visit may carry when it is stored: pixels, and nothing about where or
 * with what it was taken.
 *
 * A phone's JPEG holds, besides the picture, an EXIF block with the GPS position it was taken
 * at, XMP and IPTC blocks that may repeat it, comments, and sometimes a second picture after
 * the first (a motion photo, a depth map) with an EXIF block of its own. The rule of this
 * system is that the server never stores where a person was, so none of that is stored: the
 * phone strips what it can before uploading, and the server, whatever the phone sent, rewrites
 * the file here, from its parts, before a byte of it is kept.
 *
 * It is a whitelist, not a search for GPS: the file is read segment by segment and only what is
 * needed to draw it is copied —
 *   - the frame, the tables and the scans (every segment of the picture itself);
 *   - the JFIF header, the ICC colour profile and Adobe's colour marker, which change how the
 *     picture is drawn and hold nothing about a place;
 *   - the orientation, written anew into an EXIF block that holds that one number and no
 *     other tag (so a picture is not shown on its side).
 * Everything else — every other EXIF tag and its GPS, XMP, IPTC, comments, thumbnails, the
 * makers' own blocks — is left behind, and so is anything after the end of the first picture.
 * What cannot be read as a JPEG at all is not stored (`null`): a file that cannot be read
 * cannot be said to carry no position.
 */

const MARKER_PREFIX = 0xff
const START_OF_IMAGE = 0xd8
const END_OF_IMAGE = 0xd9
const START_OF_SCAN = 0xda
const JFIF_APP = 0xe0
const EXIF_APP = 0xe1
const ICC_APP = 0xe2
const ADOBE_APP = 0xee
/** Markers with no length: restart intervals and the temporary one. */
const TEM = 0x01
const FIRST_RESTART = 0xd0
const LAST_RESTART = 0xd7
/** `0xc0`–`0xcf` are frames, except these three, which are tables or reserved. */
const DEFINE_HUFFMAN = 0xc4
const RESERVED_JPG = 0xc8
const DEFINE_ARITHMETIC = 0xcc
/** Quantization, number of lines, restart interval, hierarchical frame and expansion. */
const PICTURE_TABLES: ReadonlySet<number> = new Set([0xdb, 0xdc, 0xdd, 0xde, 0xdf])

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] // "Exif\0\0"
const JFIF_HEADER = [0x4a, 0x46, 0x49, 0x46, 0x00] // "JFIF\0"
const ICC_HEADER = [0x49, 0x43, 0x43, 0x5f, 0x50, 0x52, 0x4f, 0x46, 0x49, 0x4c, 0x45, 0x00] // "ICC_PROFILE\0"
const ADOBE_HEADER = [0x41, 0x64, 0x6f, 0x62, 0x65] // "Adobe"

/**
 * A phone's photo has a few dozen segments. A file of thousands is not one: it is refused (null)
 * instead of being walked, and the output is never spread into a call (a spread of a couple of
 * hundred thousand segments throws a RangeError).
 */
const MAX_SEGMENTS = 4096

const ORIENTATION_TAG = 0x0112
const TIFF_SHORT = 3
const IFD_ENTRY_BYTES = 12

function startsWith(bytes: Uint8Array, header: readonly number[]): boolean {
  return header.length <= bytes.length && header.every((value, index) => bytes[index] === value)
}

function isFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== DEFINE_HUFFMAN && marker !== RESERVED_JPG && marker !== DEFINE_ARITHMETIC
}

/** Whether a segment is part of drawing the picture, as opposed to saying something about it. */
function isKept(marker: number, payload: Uint8Array): boolean {
  if (marker >= 0xc0 && marker <= 0xcf) return marker !== RESERVED_JPG
  if (PICTURE_TABLES.has(marker)) return true
  if (marker === START_OF_SCAN) return true
  if (marker === JFIF_APP) return startsWith(payload, JFIF_HEADER)
  if (marker === ICC_APP) return startsWith(payload, ICC_HEADER)
  if (marker === ADOBE_APP) return startsWith(payload, ADOBE_HEADER)
  return false
}

/** The orientation (1–8) of an EXIF block, or null: the one tag of it that is kept. Never throws. */
function exifOrientation(payload: Uint8Array): number | null {
  if (!startsWith(payload, EXIF_HEADER)) return null
  const tiff = payload.subarray(EXIF_HEADER.length)
  if (tiff.length < 8) return null
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const byteOrder = view.getUint16(0)
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return null
  const little = byteOrder === 0x4949
  if (view.getUint16(2, little) !== 42) return null

  const ifd = view.getUint32(4, little)
  if (ifd + 2 > tiff.length) return null
  const count = view.getUint16(ifd, little)
  for (let entry = 0; entry < count; entry++) {
    const at = ifd + 2 + entry * IFD_ENTRY_BYTES
    if (at + IFD_ENTRY_BYTES > tiff.length) return null
    if (view.getUint16(at, little) !== ORIENTATION_TAG) continue
    if (view.getUint16(at + 2, little) !== TIFF_SHORT || view.getUint32(at + 4, little) !== 1) return null
    const value = view.getUint16(at + 8, little)
    return value >= 1 && value <= 8 ? value : null
  }
  return null
}

/** An EXIF block with the orientation and nothing else: big-endian, one entry, no next directory. */
function orientationSegment(orientation: number): Uint8Array {
  const tiff = [
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // header, first directory at 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, // orientation, SHORT, 1
    0x00, 0x00, 0x00, 0x00, // no next directory
  ]
  const length = 2 + EXIF_HEADER.length + tiff.length
  return Uint8Array.from([MARKER_PREFIX, EXIF_APP, length >> 8, length & 0xff, ...EXIF_HEADER, ...tiff])
}

/** Where the entropy-coded data of a scan ends: the next real marker, or -1 when there is none. */
function scanEnd(bytes: Uint8Array, from: number): number {
  for (let at = from; at + 1 < bytes.length; at++) {
    if (bytes[at] !== MARKER_PREFIX) continue
    const next = bytes[at + 1] as number
    if (next === 0x00 || (next >= FIRST_RESTART && next <= LAST_RESTART)) {
      at += 1
    } else if (next !== MARKER_PREFIX) {
      return at
    }
  }
  return -1
}

/**
 * The same picture without anything that says where or how it was taken, or `null` when the
 * bytes are not a JPEG that can be read to its end. See the top of the file for what stays.
 */
export function stripPhotoMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const size = bytes.length
  if (size < 4 || bytes[0] !== MARKER_PREFIX || bytes[1] !== START_OF_IMAGE) return null

  const kept: Uint8Array[] = []
  let orientation: number | null = null
  let sawFrame = false
  let sawScan = false
  let segments = 0
  let at = 2

  while (at < size) {
    if (bytes[at] !== MARKER_PREFIX) return null
    let marker = at + 1
    while (marker < size && bytes[marker] === MARKER_PREFIX) marker += 1
    if (marker >= size) return null
    const code = bytes[marker] as number
    const start = marker - 1
    at = marker + 1
    segments += 1
    if (segments > MAX_SEGMENTS) return null

    if (code === END_OF_IMAGE) {
      if (!sawFrame || !sawScan) return null
      const out: Uint8Array[] = [Uint8Array.from([MARKER_PREFIX, START_OF_IMAGE])]
      // The orientation goes after the JFIF header when there is one, which must come first.
      const afterJfif = kept[0]?.[1] === JFIF_APP ? 1 : 0
      const exif = orientation === null ? [] : [orientationSegment(orientation)]
      for (const part of kept.slice(0, afterJfif)) out.push(part)
      for (const part of exif) out.push(part)
      for (const part of kept.slice(afterJfif)) out.push(part)
      out.push(Uint8Array.from([MARKER_PREFIX, END_OF_IMAGE]))
      const result = new Uint8Array(out.reduce((total, part) => total + part.length, 0))
      let written = 0
      for (const part of out) {
        result.set(part, written)
        written += part.length
      }
      return result
    }
    if (code === 0x00) return null
    if (code === START_OF_IMAGE || code === TEM || (code >= FIRST_RESTART && code <= LAST_RESTART)) continue

    if (at + 2 > size) return null
    const length = ((bytes[at] as number) << 8) | (bytes[at + 1] as number)
    if (length < 2 || at + length > size) return null
    const end = at + length
    const payload = bytes.subarray(at + 2, end)

    if (code === EXIF_APP && orientation === null) orientation = exifOrientation(payload)
    if (isFrame(code)) sawFrame = true
    if (isKept(code, payload)) kept.push(bytes.subarray(start, end))
    at = end

    if (code === START_OF_SCAN) {
      if (!sawFrame) return null
      const next = scanEnd(bytes, end)
      if (next < 0) return null
      kept.push(bytes.subarray(end, next))
      sawScan = true
      at = next
    }
  }
  return null
}
