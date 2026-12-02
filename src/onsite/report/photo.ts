/**
 * A photo for a report, from the camera to the capture folder (spec §5.2):
 *
 * 1. The camera writes the shot where it is told — the capture folder — or,
 *    if it ignores that, in its own cache, which the system purges (Android
 *    even deletes it when the app exits). Either way it is moved at once to a
 *    name of ours, `tmpPathFor(<mediaId>_original)`, under `Documents/onsite/tmp`.
 * 2. It is shrunk to 1600 px on its longest side, JPEG quality 72
 *    (`PHOTO_MAX_SIDE`, `PHOTO_QUALITY`), with the orientation applied to the
 *    pixels and no EXIF kept (`keepMeta: false`: no GPS, no camera serial; the
 *    app never asks for a place for a photo).
 * 3. The shrunk copy is moved to the capture's own file, `tmpPathFor(mediaId)` —
 *    a name nothing holds yet, so the move is a plain rename — and only then is
 *    the original let go. At every moment at least one whole copy is in the
 *    capture folder; a failure keeps what there is, and the person is told to
 *    take another (the camera is still open).
 */
import ImageResizer from 'react-native-image-resizer';
import RNFS from 'react-native-fs';
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import {
  PHOTO_MAX_SIDE,
  PHOTO_MIME,
  PHOTO_QUALITY,
} from '~/features/reports/media';
import { MediaKind } from '~/features/reports/types';
import { createOnsiteFiles } from '../outbox/files';
import type { FileSystem } from '../outbox/files';
import type { OnsiteFiles } from '../outbox/sqlite-store';
import { CAPTURE_COPIED_TEXTS, CAPTURE_TEXTS } from './texts';

const LOG_SCOPE = 'photo';
const FILE_SCHEME = 'file://';
/** The full-size shot's name, next to the capture's own: `<mediaId>_original`. */
const ORIGINAL_SUFFIX = '_original';

/** What the resizer is told: the web's photo, made on the phone. */
export const SHRINK = {
  maxSide: PHOTO_MAX_SIDE,
  format: 'JPEG',
  /** The resizer takes 0–100. */
  quality: Math.round(PHOTO_QUALITY * 100),
  /** None of our own: the EXIF orientation is applied by the resizer itself. */
  rotation: 0,
  /** No EXIF in the result: no place, no device data. */
  keepMeta: false,
  options: { mode: 'contain', onlyScaleDown: true },
} as const;

/**
 * Room a photo needs before the shutter: the camera's full-size JPEG (3–6 MB
 * on the phones in use), its shrunk copy and the row that records it. Kept
 * low on purpose: iOS reports free space without what it would purge on
 * demand, so a higher bar would refuse FOTO on a phone that has room; a shot
 * that still does not fit fails as «No se pudo tomar la foto. Toma otra.».
 */
export const PHOTO_NEEDS_BYTES = 8 * 1024 * 1024;

export enum PhotoProblem {
  /** The shot could not be moved out of the camera's place. */
  NOT_KEPT = 'not_kept',
  /** The phone could not shrink it (memory on a low-end phone, a damaged file). */
  NOT_SHRUNK = 'not_shrunk',
}

const PROBLEM_LINES: Record<PhotoProblem, string> = {
  [PhotoProblem.NOT_KEPT]: CAPTURE_TEXTS.photoNotTaken,
  [PhotoProblem.NOT_SHRUNK]: CAPTURE_COPIED_TEXTS.photoFailed,
};

/** A photo that did not make it to the capture folder; its message is the line the camera shows. */
export class PhotoError extends AppError {
  readonly problem: PhotoProblem;

  constructor(problem: PhotoProblem) {
    super('UNKNOWN', PROBLEM_LINES[problem]);
    this.name = 'PhotoError';
    this.problem = problem;
  }
}

export interface ShrunkPhoto {
  /** Where the resizer wrote it: its own name in the folder it was given. Never handed to the store. */
  path: string;
  size: number;
  mime: typeof PHOTO_MIME;
}

/** A photo ready to keep: exactly at `tmpPathFor(mediaId)`. */
export interface CapturedPhoto {
  kind: MediaKind.PHOTO;
  mediaId: string;
  tmpPath: string;
  mime: typeof PHOTO_MIME;
}

export interface PhotoDeps {
  files: OnsiteFiles;
  fs: Pick<FileSystem, 'moveFile'>;
  resize: typeof ImageResizer.createResizedImage;
}

/** A path as the file system wants it: libraries may hand back a `file://` URL (iOS). */
function plain(pathOrUri: string): string {
  if (!pathOrUri.startsWith(FILE_SCHEME)) return pathOrUri;
  const bare = pathOrUri.slice(FILE_SCHEME.length);
  try {
    return decodeURI(bare);
  } catch {
    return bare;
  }
}

function defaults(): PhotoDeps {
  return {
    files: createOnsiteFiles(),
    fs: RNFS,
    resize: (...args) => ImageResizer.createResizedImage(...args),
  };
}

/** The web's photo from `path`: 1600 px at quality 72, written by the resizer into `intoDir`. */
export async function shrinkPhoto(
  path: string,
  intoDir: string,
  resize: PhotoDeps['resize'] = defaults().resize,
): Promise<ShrunkPhoto> {
  const shrunk = await resize(
    `${FILE_SCHEME}${plain(path)}`,
    SHRINK.maxSide,
    SHRINK.maxSide,
    SHRINK.format,
    SHRINK.quality,
    SHRINK.rotation,
    intoDir,
    SHRINK.keepMeta,
    { ...SHRINK.options },
  );
  return { path: plain(shrunk.path), size: shrunk.size, mime: PHOTO_MIME };
}

/**
 * Takes a shot from wherever the camera left it to the capture's own file,
 * shrunk. Throws `PhotoError`; whatever copy exists is kept.
 */
export async function keepShot(
  shotPath: string,
  mediaId: string,
  overrides: Partial<PhotoDeps> = {},
): Promise<CapturedPhoto> {
  const deps: PhotoDeps = { ...defaults(), ...overrides };
  const { files, fs } = deps;
  const original = files.tmpPathFor(`${mediaId}${ORIGINAL_SUFFIX}`);
  const tmpPath = files.tmpPathFor(mediaId);
  let dir: string;
  try {
    dir = await files.prepareTmpDir();
    await fs.moveFile(plain(shotPath), original);
  } catch (err) {
    logger.error(LOG_SCOPE, err);
    throw new PhotoError(PhotoProblem.NOT_KEPT);
  }
  let shrunk: ShrunkPhoto;
  try {
    shrunk = await shrinkPhoto(original, dir, deps.resize);
    await fs.moveFile(shrunk.path, tmpPath);
  } catch (err) {
    // The original stays in the capture folder: never deleted on a failure.
    logger.error(LOG_SCOPE, err);
    throw new PhotoError(PhotoProblem.NOT_SHRUNK);
  }
  try {
    await files.discardTemp(original);
  } catch (err) {
    // A leftover full-size copy, swept with the folder's old files (T2.12).
    logger.error(LOG_SCOPE, err);
  }
  return { kind: MediaKind.PHOTO, mediaId, tmpPath, mime: PHOTO_MIME };
}
