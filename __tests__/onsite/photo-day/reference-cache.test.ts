/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import {
  createReferenceCache,
  REFERENCE_MAX_BYTES,
} from '../../../src/onsite/photo-day/reference-cache';
import type { ReferenceFiles } from '../../../src/onsite/photo-day/reference-cache';
import { nodeFileSystem } from '../../../test-support/node-files';
import { tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// The reference photos on the phone's disk: downloaded once in the background, read without the network, replaced
// when the reference changes, cleaned when a point is retired, and never half a photo.

const nodeFiles: ReferenceFiles = {
  ...nodeFileSystem,
  readDir: async dir => fs.readdirSync(dir).map(name => ({ name })),
};
const P1 = { id: 'p1', referenceKey: 'ref-p1' };
const P2 = { id: 'p2', referenceKey: 'ref-p2' };

function setup(sizeOf: (pointId: string) => number = () => 1000) {
  const docs = tempDir();
  const downloads: string[] = [];
  const cache = createReferenceCache({
    fs: nodeFiles,
    documents: () => docs,
    owner: 'persona-p',
    download: async (pointId, toFile) => {
      downloads.push(pointId);
      fs.writeFileSync(toFile, Buffer.alloc(sizeOf(pointId), 1));
    },
  });
  const refs = () => {
    const dir = path.join(docs, 'onsite/refs/persona-p');
    return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  };
  return { cache, downloads, refs, docs };
}

describe('the reference photos on the phone', () => {
  it('are downloaded once, and read from disk after that — never from the network', async () => {
    const s = setup();

    await s.cache.sync([P1, P2]);
    await s.cache.sync([P1, P2]);

    expect(s.downloads).toEqual(['p1', 'p2']);
    expect(await s.cache.cachedUri(P1)).toBe(`file://${s.docs}/onsite/refs/persona-p/p1--ref-p1.jpg`);
    expect(s.refs()).toEqual(['p1--ref-p1.jpg', 'p2--ref-p2.jpg']);
  });

  it('are not there before the first sync: the ghost is simply missing', async () => {
    const s = setup();

    expect(await s.cache.cachedUri(P1)).toBeNull();
  });

  it('a new reference is a new file, and the old one goes', async () => {
    const s = setup();
    await s.cache.sync([P1]);

    await s.cache.sync([{ id: 'p1', referenceKey: 'frame-9' }]);

    expect(s.refs()).toEqual(['p1--frame-9.jpg']);
    expect(await s.cache.cachedUri(P1)).toBeNull();
    expect(await s.cache.cachedUri({ id: 'p1', referenceKey: 'frame-9' })).not.toBeNull();
  });

  it('a retired point is cleaned up: it is no longer in the server’s answer', async () => {
    const s = setup();
    await s.cache.sync([P1, P2]);

    await s.cache.sync([P2]);

    expect(s.refs()).toEqual(['p2--ref-p2.jpg']);
  });

  it('a photo over the cap is not kept: that point has no ghost, and nothing is left behind', async () => {
    const s = setup(pointId => (pointId === 'p1' ? REFERENCE_MAX_BYTES + 1 : 1000));

    await s.cache.sync([P1, P2]);

    expect(await s.cache.cachedUri(P1)).toBeNull();
    expect(s.refs()).toEqual(['p2--ref-p2.jpg']);
  });

  it('a download that fails leaves no half photo, and the next sync tries again', async () => {
    const docs = tempDir();
    let fail = true;
    const cache = createReferenceCache({
      fs: nodeFiles,
      documents: () => docs,
      owner: 'persona-p',
      download: async (_id, toFile) => {
        fs.writeFileSync(toFile, 'half');
        if (fail) throw new Error('sin señal');
        fs.writeFileSync(toFile, 'whole photo');
      },
    });

    await cache.sync([P1]);
    expect(await cache.cachedUri(P1)).toBeNull();
    expect(fs.readdirSync(path.join(docs, 'onsite/refs/persona-p'))).toEqual([]);

    fail = false;
    await cache.sync([P1]);
    expect(await cache.cachedUri(P1)).not.toBeNull();
  });

  it('never trusts a name from the server: nothing outside the folder is written', async () => {
    const s = setup();

    await s.cache.sync([{ id: '../x', referenceKey: 'ref' }, { id: 'p1', referenceKey: 'a/b' }]);

    expect(s.downloads).toEqual([]);
    expect(await s.cache.cachedUri({ id: '../x', referenceKey: 'ref' })).toBeNull();
  });

  it('never throws: the ghost is optional', async () => {
    const cache = createReferenceCache({
      fs: { ...nodeFiles, mkdir: async () => { throw new Error('disk'); } },
      documents: () => '/nowhere',
      owner: 'persona-p',
      download: async () => undefined,
    });

    await expect(cache.sync([P1])).resolves.toBeUndefined();
  });

  it('are each person\'s own: another person on the phone never reads them, and her sync clears them away', async () => {
    const docs = tempDir();
    const make = (owner: string) =>
      createReferenceCache({
        fs: nodeFiles,
        documents: () => docs,
        owner,
        download: async (_id, toFile) => {
          fs.writeFileSync(toFile, Buffer.alloc(100, 1));
        },
      });
    const ana = make('persona-ana');
    const beto = make('persona-beto');
    await ana.sync([P1]);

    expect(await beto.cachedUri(P1)).toBeNull();
    await beto.sync([P2]);

    expect(fs.readdirSync(path.join(docs, 'onsite/refs'))).toEqual(['persona-beto']);
    expect(await ana.cachedUri(P1)).toBeNull();
  });

  it('never trusts an owner that is not a plain key: nothing is read or written', async () => {
    const docs = tempDir();
    const downloads: string[] = [];
    const cache = createReferenceCache({
      fs: nodeFiles,
      documents: () => docs,
      owner: '../otra',
      download: async pointId => {
        downloads.push(pointId);
      },
    });

    await cache.sync([P1]);

    expect(downloads).toEqual([]);
    expect(await cache.cachedUri(P1)).toBeNull();
  });
});
