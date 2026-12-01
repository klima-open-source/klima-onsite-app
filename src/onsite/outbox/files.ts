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

const MESSAGE_BAD_NAME = 'El archivo no tiene un nombre válido.';
const MESSAGE_NOTHING_TO_SAVE = 'La grabación ya no está en el teléfono.';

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
  stat(path: string): Promise<{ size: number }>;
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
  const absolute = (relPath: string) => `${documents()}/${relPath}`;

  async function removeIfThere(target: string): Promise<void> {
    if (await fs.exists(target)) await fs.unlink(target);
  }

  const isUnder = (file: string, relDir: string): boolean =>
    normalized(file).startsWith(`${normalized(absolute(relDir))}/`);

  return {
    async prepareTmpDir() {
      const dir = absolute(TMP_DIR);
      await fs.mkdir(dir, DIR_OPTIONS);
      return dir;
    },
    tmpPathFor(mediaId) {
      if (!SAFE_NAME.test(mediaId)) {
        throw new AppError('UNKNOWN', MESSAGE_BAD_NAME);
      }
      return `${absolute(TMP_DIR)}/${mediaId}`;
    },
    isCaptureTmp: file => isUnder(file, TMP_DIR),
    isStoredPath: file => isUnder(file, MEDIA_DIR),
    hasTemp: file => fs.exists(file),
    async saveFrom(tmpPath, mediaId, extension) {
      const relPath = `${MEDIA_DIR}/${mediaId}.${extension}`;
      const target = absolute(relPath);
      await fs.mkdir(absolute(MEDIA_DIR), DIR_OPTIONS);
      if (!(await fs.exists(tmpPath))) {
        // A save that was cut short after the move: the stored file is the
        // only copy there is. It is kept, never deleted to be "saved again".
        if (!(await fs.exists(target))) {
          throw new AppError('UNKNOWN', MESSAGE_NOTHING_TO_SAVE);
        }
        const { size } = await fs.stat(target);
        return { relPath, size: Number(size) };
      }
      // The capture is still in its temporary file, so what is at the target
      // is an earlier or partial copy of it: replaced, then moved atomically.
      await removeIfThere(target);
      await fs.moveFile(tmpPath, target);
      const { size } = await fs.stat(target);
      return { relPath, size: Number(size) };
    },
    async sizeOf(relPath) {
      const target = absolute(relPath);
      if (!(await fs.exists(target))) return null;
      return Number((await fs.stat(target)).size);
    },
    async moveBack(relPath, tmpPath) {
      await fs.moveFile(absolute(relPath), tmpPath);
    },
    discardTemp: tmpPath => removeIfThere(tmpPath),
    remove: relPath => removeIfThere(absolute(relPath)),
    uriOf: relPath => `${FILE_SCHEME}${absolute(relPath)}`,
  };
}
