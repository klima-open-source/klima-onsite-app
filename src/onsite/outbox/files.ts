/**
 * Where the outbox keeps photos and voice notes: `Documents/onsite/media/`
 * (spec §5.3), each named by its media id. The database keeps the path
 * relative to the documents folder, never the absolute one: iOS moves the
 * app's container when the app is updated, and an absolute path saved before
 * would point nowhere after (`src/facial/services/BackendService.ts:66-105`).
 */
import RNFS from 'react-native-fs';
import type { OnsiteFiles } from './sqlite-store';

const MEDIA_DIR = 'onsite/media';
const FILE_SCHEME = 'file://';

/** The part of react-native-fs these files use: what the tests replace with Node's `fs`. */
export interface FileSystem {
  mkdir(path: string): Promise<void>;
  moveFile(from: string, to: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  unlink(path: string): Promise<void>;
  stat(path: string): Promise<{ size: number }>;
}

export function createOnsiteFiles(
  fs: FileSystem = RNFS,
  /** Read on every call: the folder of this launch, not of the one that saved the file. */
  documents: () => string = () => RNFS.DocumentDirectoryPath,
): OnsiteFiles {
  const absolute = (relPath: string) => `${documents()}/${relPath}`;
  return {
    async saveFrom(tmpPath, mediaId, extension) {
      const relPath = `${MEDIA_DIR}/${mediaId}.${extension}`;
      const target = absolute(relPath);
      await fs.mkdir(absolute(MEDIA_DIR));
      // Only a file no row points at can be here (the store checks first):
      // what a phone killed between the move and the row left behind.
      if (await fs.exists(target)) await fs.unlink(target);
      await fs.moveFile(tmpPath, target);
      const { size } = await fs.stat(target);
      return { relPath, size: Number(size) };
    },
    exists: relPath => fs.exists(absolute(relPath)),
    async remove(relPath) {
      const target = absolute(relPath);
      if (await fs.exists(target)) await fs.unlink(target);
    },
    uriOf: relPath => `${FILE_SCHEME}${absolute(relPath)}`,
  };
}
