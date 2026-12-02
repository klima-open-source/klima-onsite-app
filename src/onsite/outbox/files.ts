/**
 * Where the outbox keeps photos and voice notes: `Documents/onsite/media/`
 * (spec §5.3), each named by its media id. The database keeps the path
 * relative to the documents folder, never the absolute one: iOS moves the
 * app's container when the app is updated, and an absolute path saved before
 * would point nowhere after (`src/facial/services/BackendService.ts:66-105`).
 *
 * The folder is excluded from the phone's cloud backup (iOS flag at creation;
 * on Android `allowBackup="false"` covers the whole app): a field recording
 * waiting to be sent is private, and Documents is the folder that is not
 * purgeable. A file is never deleted here to "make room" for another: the only
 * deletions are of a file that is already the stored copy being replaced by a
 * newer capture of the same id, or of a temporary file once the stored one is
 * confirmed.
 */
import RNFS from 'react-native-fs';
import { AppError } from '~/core/errors';
import type { OnsiteFiles } from './sqlite-store';

const MEDIA_DIR = 'onsite/media';
/** Where captures are written before they are stored: Documents, never a folder the system purges. */
const TMP_DIR = 'onsite/tmp';
const SAFE_NAME = /^[A-Za-z0-9_-]+$/;
const FILE_SCHEME = 'file://';

/**
 * The one extension a capture's temporary file may carry: iOS's recorder
 * (AVAudioRecorder) picks the container from it, so a voice note is written
 * as `<mediaId>.m4a` to come out an MPEG-4 file. Nothing else gets one — a
 * photo's file stays `<mediaId>` — and a name a library chose for itself
 * (`mrousavy123.jpg`, `<UUID>.JPEG`) is never a capture.
 */
export enum CaptureExtension {
  M4A = 'm4a',
}

const CAPTURE_EXTENSIONS: ReadonlySet<string> = new Set(
  Object.values(CaptureExtension),
);

/** `<safe name>` or `<safe name>.<a capture's extension>`: one dot at most, and only before an allowed extension. */
function isCaptureName(name: string): boolean {
  const dot = name.indexOf('.');
  if (dot < 0) return SAFE_NAME.test(name);
  return (
    SAFE_NAME.test(name.slice(0, dot)) &&
    CAPTURE_EXTENSIONS.has(name.slice(dot + 1))
  );
}

const MESSAGE_BAD_NAME = 'El archivo no tiene un nombre válido.';
const MESSAGE_NOTHING_TO_SAVE = 'La grabación ya no está en el teléfono.';
const MESSAGE_NOT_A_CAPTURE = 'Esa ruta no es la de una captura.';
const MESSAGE_PROBE_LATE =
  'El teléfono no respondió a tiempo al buscar un archivo. Se intenta de nuevo.';

/**
 * How long the phone has to say whether a file is there, and how big. Past
 * it the call fails as "retry later" (`UNKNOWN`): a run or a save never waits
 * forever on a phone that does not answer (iOS before the first unlock, heavy
 * I/O), and nothing is ever deleted on the strength of a probe that did not
 * answer.
 */
export const FILE_PROBE_DEADLINE_MS = 10_000;

/** What a folder is created with: no cloud backup of a report not yet sent. */
const DIR_OPTIONS = { NSURLIsExcludedFromBackupKey: true } as const;

/** The part of react-native-fs these files use: what the tests replace with Node's `fs`. */
export interface FileSystem {
  mkdir(
    path: string,
    options?: { NSURLIsExcludedFromBackupKey?: boolean },
  ): Promise<void>;
  moveFile(from: string, to: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  unlink(path: string): Promise<void>;
  stat(path: string): Promise<{ size: number; isFile(): boolean }>;
}

/** `a/./b/../c` as `a/c`: so a path cannot hide where it points. */
function normalized(file: string): string {
  const parts: string[] = [];
  for (const part of file.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return `/${parts.join('/')}`;
}

export function createOnsiteFiles(
  fs: FileSystem = RNFS,
  /** Read on every call: the folder of this launch, not of the one that saved the file. */
  documents: () => string = () => RNFS.DocumentDirectoryPath,
): OnsiteFiles {
  // The one place the documents folder is turned into a plain path: a trailing
  // slash from the platform must not make every path built on it look unplain
  // (and so every capture fail `isCaptureTmp`).
  const base = () => normalized(documents()).replace(/\/$/, '');
  const absolute = (relPath: string) => `${base()}/${relPath}`;

  /** A probe of the phone's files, raced with its deadline. */
  async function probe<T>(asked: Promise<T>): Promise<T> {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      deadline = setTimeout(
        () => reject(new AppError('UNKNOWN', MESSAGE_PROBE_LATE)),
        FILE_PROBE_DEADLINE_MS,
      );
    });
    try {
      return await Promise.race([asked, late]);
    } finally {
      clearTimeout(deadline);
    }
  }

  const exists = (file: string) => probe(fs.exists(file));
  const stat = (file: string) => probe(fs.stat(file));

  function isCaptureTmp(file: string): boolean {
    // Exactly `<Documents>/onsite/tmp/<one safe name>[.m4a]`, written the
    // plain way: no dot segments, no doubled or trailing slash, no
    // sub-folder, and not an alias of the folder (`/private/var/...`) —
    // anything else is not a capture.
    const dir = absolute(TMP_DIR);
    if (file !== normalized(file) || !file.startsWith(`${dir}/`)) return false;
    return isCaptureName(file.slice(dir.length + 1));
  }

  async function removeIfThere(target: string): Promise<void> {
    if (await exists(target)) await fs.unlink(target);
  }

  /** A regular file, not a folder: `unlink` removes folders recursively. */
  async function isFileThere(file: string): Promise<boolean> {
    return (await exists(file)) && (await stat(file)).isFile();
  }

  return {
    async prepareTmpDir() {
      const dir = absolute(TMP_DIR);
      await fs.mkdir(dir, DIR_OPTIONS);
      return dir;
    },
    tmpPathFor(mediaId, extension) {
      if (
        !SAFE_NAME.test(mediaId) ||
        (extension !== undefined && !CAPTURE_EXTENSIONS.has(extension))
      ) {
        throw new AppError('UNKNOWN', MESSAGE_BAD_NAME);
      }
      const name = extension ? `${mediaId}.${extension}` : mediaId;
      return `${absolute(TMP_DIR)}/${name}`;
    },
    isCaptureTmp,
    hasTemp: file => isFileThere(file),
    async saveFrom(tmpPath, mediaId, extension) {
      const relPath = `${MEDIA_DIR}/${mediaId}.${extension}`;
      const target = absolute(relPath);
      await fs.mkdir(absolute(MEDIA_DIR), DIR_OPTIONS);
      if (!(await isFileThere(tmpPath))) {
        // A folder where a capture should be is never moved or removed.
        if (await exists(tmpPath)) {
          throw new AppError('UNKNOWN', MESSAGE_NOTHING_TO_SAVE);
        }
        // A save that was cut short after the move: the stored file is the
        // only copy there is. It is kept, never deleted to be "saved again".
        if (!(await exists(target))) {
          throw new AppError('UNKNOWN', MESSAGE_NOTHING_TO_SAVE);
        }
        const { size } = await stat(target);
        return { relPath, size: Number(size) };
      }
      // The capture is still in its temporary file, so what is at the target
      // is an earlier or partial copy of it: replaced, then moved atomically.
      await removeIfThere(target);
      await fs.moveFile(tmpPath, target);
      const { size } = await stat(target);
      return { relPath, size: Number(size) };
    },
    async sizeOf(relPath) {
      const target = absolute(relPath);
      if (!(await exists(target))) return null;
      return Number((await stat(target)).size);
    },
    async sizeOfUri(uri) {
      const target = uri.startsWith(FILE_SCHEME)
        ? uri.slice(FILE_SCHEME.length)
        : uri;
      if (!(await isFileThere(target))) return null;
      return Number((await stat(target)).size);
    },
    async moveBack(relPath, tmpPath) {
      await fs.moveFile(absolute(relPath), tmpPath);
    },
    async discardTemp(tmpPath) {
      // Only a capture's own temporary file: a stored file, a folder or any
      // other path handed here is a caller's mistake, never ours to delete.
      if (!isCaptureTmp(tmpPath)) {
        throw new AppError('UNKNOWN', MESSAGE_NOT_A_CAPTURE);
      }
      // Only a regular file: a folder here is a caller's mistake, not ours to delete.
      if (await isFileThere(tmpPath)) await fs.unlink(tmpPath);
    },
    remove: relPath => removeIfThere(absolute(relPath)),
    uriOf: relPath => `${FILE_SCHEME}${absolute(relPath)}`,
  };
}
