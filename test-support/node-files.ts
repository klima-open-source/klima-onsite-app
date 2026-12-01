/**
 * The file system the outbox's files use, over Node's `fs`: real moves, real
 * deletes, in a temporary folder. Stands in for react-native-fs in tests.
 */
import fs from 'fs';
import path from 'path';
import type { FileSystem } from '../src/onsite/outbox/files';

export const nodeFileSystem: FileSystem = {
  mkdir: async dir => {
    fs.mkdirSync(dir, { recursive: true });
  },
  moveFile: async (from, to) => {
    fs.renameSync(from, to);
  },
  exists: async file => fs.existsSync(file),
  unlink: async file => {
    fs.rmSync(file, { recursive: true });
  },
  stat: async file => {
    const info = fs.statSync(file);
    return { size: info.size, isFile: () => info.isFile() };
  },
};

/** What the recorder or the camera leaves behind: a file in a temporary folder. */
export function writeTemp(dir: string, name: string, content: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}
