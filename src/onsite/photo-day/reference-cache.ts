/**
 * The reference photos of the points, kept on the phone's disk so the ghost over the camera works without signal
 * and is never downloaded at the moment someone opens the camera.
 *
 * - One file per point and version of its reference: `<point>--<reference key>.jpg` in
 *   `Documents/onsite/refs/<owner>/`, the folder of the person (her key, as the rest of her data on the phone): another
 *   person on the phone never reads it, and her sync deletes the folders of everyone else's. The key changes when the reference does (`TodayPhotoPoint.referenceKey`), so a new reference is a new file, and
 *   the old one goes with the next sync.
 * - `sync` runs in the background when the card has the server's answer — that is, with signal — and downloads only
 *   what is missing. A file over the cap (a reference is a few hundred KB) is thrown away and the point simply has
 *   no ghost. A file that is a point's no more (it was retired) is deleted with the sync.
 * - A download goes to a `.part` file and is moved into place whole, so a ghost is never half a photo.
 * - Reading never touches the network: `cachedUri` says where the file is, or null.
 *
 * The file carries no position: the server serves it rewritten without metadata.
 */
import { logger } from '~/core/logger';
import type { FileSystem } from '../outbox/files';

const LOG_SCOPE = 'photo-day';
const REFS_DIR = 'onsite/refs';
const FILE_SCHEME = 'file://';
const SAFE_NAME = /^[A-Za-z0-9_-]+$/;
const SEPARATOR = '--';
const EXTENSION = '.jpg';
const PART = '.part';

/** A reference is a few hundred KB: a photo over this is not kept, and its point has no ghost. */
export const REFERENCE_MAX_BYTES = 600 * 1024;

/** The part of the file system the cache uses: react-native-fs on the phone, Node's `fs` in the tests. */
export interface ReferenceFiles extends Pick<FileSystem, 'mkdir' | 'moveFile' | 'exists' | 'unlink' | 'stat'> {
  readDir(dir: string): Promise<Array<{ name: string }>>;
}

/** A point and the version of its reference, as the server last said. */
export interface ReferenceWanted {
  id: string;
  referenceKey: string;
}

export interface ReferenceCache {
  /** Where the point's current reference is on this phone as an address an `Image` reads; null when it is not. */
  cachedUri(point: ReferenceWanted): Promise<string | null>;
  /** Downloads what is missing and deletes what is no longer wanted. Never throws: the ghost is optional. */
  sync(points: readonly ReferenceWanted[]): Promise<void>;
}

export function createReferenceCache(deps: {
  fs: ReferenceFiles;
  /** Read on every call: the folder of this launch, not of the one that saved the file. */
  documents: () => string;
  /** The person's key (`ownerKeyOf`): her folder, and nobody else's. */
  owner: string;
  /** Writes the point's reference to `toFile`, as the person the phone is signed in as. */
  download: (pointId: string, toFile: string) => Promise<void>;
}): ReferenceCache {
  const root = () => `${deps.documents().replace(/\/$/, '')}/${REFS_DIR}`;
  const ownerSafe = SAFE_NAME.test(deps.owner);
  const dir = () => `${root()}/${deps.owner}`;

  function nameOf(point: ReferenceWanted): string | null {
    return SAFE_NAME.test(point.id) && SAFE_NAME.test(point.referenceKey)
      ? `${point.id}${SEPARATOR}${point.referenceKey}${EXTENSION}`
      : null;
  }

  async function isKept(file: string): Promise<boolean> {
    try {
      if (!(await deps.fs.exists(file))) return false;
      const info = await deps.fs.stat(file);
      return info.isFile() && Number(info.size) > 0;
    } catch {
      return false;
    }
  }

  async function fetchOne(point: ReferenceWanted, name: string): Promise<void> {
    const target = `${dir()}/${name}`;
    const part = `${target}${PART}`;
    try {
      await deps.download(point.id, part);
      const size = Number((await deps.fs.stat(part)).size);
      if (size === 0 || size > REFERENCE_MAX_BYTES) {
        await deps.fs.unlink(part);
        return;
      }
      await deps.fs.moveFile(part, target);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      try {
        if (await deps.fs.exists(part)) await deps.fs.unlink(part);
      } catch {
        // A leftover `.part` is swept by the next sync.
      }
    }
  }

  return {
    async cachedUri(point) {
      const name = nameOf(point);
      if (name === null || !ownerSafe) return null;
      const file = `${dir()}/${name}`;
      return (await isKept(file)) ? `${FILE_SCHEME}${file}` : null;
    },

    async sync(points) {
      if (!ownerSafe) return;
      try {
        await deps.fs.mkdir(dir());
        // Nobody else's folder stays on the phone: what another person kept is gone with the next sync of this one.
        for (const entry of await deps.fs.readDir(root())) {
          if (entry.name !== deps.owner) await deps.fs.unlink(`${root()}/${entry.name}`);
        }
        const wanted = new Map<string, ReferenceWanted>();
        for (const point of points) {
          const name = nameOf(point);
          if (name !== null) wanted.set(name, point);
        }
        // What is no longer wanted goes first: a retired point, an old reference, a half download.
        for (const entry of await deps.fs.readDir(dir())) {
          if (!wanted.has(entry.name)) await deps.fs.unlink(`${dir()}/${entry.name}`);
        }
        for (const [name, point] of wanted) {
          if (!(await isKept(`${dir()}/${name}`))) await fetchOne(point, name);
        }
      } catch (err) {
        logger.error(LOG_SCOPE, err);
      }
    },
  };
}
