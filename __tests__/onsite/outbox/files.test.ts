/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import {
  createOnsiteFiles,
  FILE_PROBE_DEADLINE_MS,
} from '../../../src/onsite/outbox/files';
import type { FileSystem } from '../../../src/onsite/outbox/files';
import { nodeFileSystem, writeTemp } from '../../../test-support/node-files';
import { tempDir } from '../../../test-support/node-sqlite';

describe('createOnsiteFiles', () => {
  it('a documents folder given with a trailing slash still accepts its own captures', async () => {
    const docs = path.join(tempDir(), 'Documents');
    fs.mkdirSync(docs, { recursive: true });
    const files = createOnsiteFiles(nodeFileSystem, () => `${docs}/`);

    const tmp = files.tmpPathFor('m1');
    expect(tmp).toBe(`${docs}/onsite/tmp/m1`);
    expect(files.isCaptureTmp(tmp)).toBe(true);
    writeTemp(path.dirname(tmp), path.basename(tmp), 'audio');

    const saved = await files.saveFrom(tmp, 'm1', 'm4a');

    expect(saved).toEqual({ relPath: 'onsite/media/m1.m4a', size: 5 });
    expect(files.uriOf(saved.relPath)).toBe(
      `file://${docs}/onsite/media/m1.m4a`,
    );
    expect(await files.sizeOf(saved.relPath)).toBe(5);
  });

  it('reads the size of a stored file where an upload reads it, and null when it is gone', async () => {
    const docs = path.join(tempDir(), 'Documents');
    const files = createOnsiteFiles(nodeFileSystem, () => docs);
    const tmp = files.tmpPathFor('m1');
    writeTemp(path.dirname(tmp), path.basename(tmp), 'jpeg!');
    const saved = await files.saveFrom(tmp, 'm1', 'jpg');
    const uri = files.uriOf(saved.relPath);

    expect(await files.sizeOfUri(uri)).toBe(5);
    await files.remove(saved.relPath);
    expect(await files.sizeOfUri(uri)).toBeNull();
  });

  it('a folder where a stored file should be is not a file to upload', async () => {
    const docs = path.join(tempDir(), 'Documents');
    const files = createOnsiteFiles(nodeFileSystem, () => docs);
    fs.mkdirSync(path.join(docs, 'onsite', 'media', 'm1.m4a'), {
      recursive: true,
    });

    expect(
      await files.sizeOfUri(files.uriOf('onsite/media/m1.m4a')),
    ).toBeNull();
  });

  it('a file probe that never answers fails at its deadline, and nothing is deleted on the way', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      const docs = path.join(tempDir(), 'Documents');
      const unlinked: string[] = [];
      const stuck: FileSystem = {
        ...nodeFileSystem,
        // iOS before the first unlock, or a phone under heavy I/O: no answer at all.
        exists: () => new Promise(() => undefined),
        stat: () => new Promise(() => undefined),
        unlink: async file => {
          unlinked.push(file);
        },
      };
      const files = createOnsiteFiles(stuck, () => docs);
      const tmp = files.tmpPathFor('m1');
      const probes = [
        files.sizeOf('onsite/media/m1.m4a'),
        files.sizeOfUri(files.uriOf('onsite/media/m1.m4a')),
        files.hasTemp(tmp),
        files.discardTemp(tmp),
        files.remove('onsite/media/m1.m4a'),
      ].map(probe =>
        probe.then(
          () => 'answered',
          (err: { code?: string }) => err.code,
        ),
      );

      await jest.advanceTimersByTimeAsync(FILE_PROBE_DEADLINE_MS);

      expect(await Promise.all(probes)).toEqual([
        'UNKNOWN',
        'UNKNOWN',
        'UNKNOWN',
        'UNKNOWN',
        'UNKNOWN',
      ]);
      expect(unlinked).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a probe that answers in time leaves no timer behind', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      const docs = path.join(tempDir(), 'Documents');
      const files = createOnsiteFiles(nodeFileSystem, () => docs);
      expect(await files.sizeOf('onsite/media/none.m4a')).toBeNull();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('discardTemp deletes only a capture’s own temporary file: a stored file, a folder or another path is refused untouched', async () => {
    const docs = path.join(tempDir(), 'Documents');
    const files = createOnsiteFiles(nodeFileSystem, () => docs);
    const tmp = files.tmpPathFor('m1');
    writeTemp(path.dirname(tmp), path.basename(tmp), 'jpeg!');
    const stored = path.join(docs, 'onsite', 'media', 'm2.m4a');
    writeTemp(path.dirname(stored), path.basename(stored), 'aac');
    const libraryName = path.join(docs, 'onsite', 'tmp', 'mrousavy1.jpg');
    writeTemp(path.dirname(libraryName), path.basename(libraryName), 'jpeg');

    for (const bad of [
      stored,
      path.join(docs, 'onsite', 'media'),
      path.join(docs, 'onsite', 'tmp'),
      libraryName,
      `${path.join(docs, 'onsite', 'tmp')}/../media/m2.m4a`,
    ]) {
      await expect(files.discardTemp(bad)).rejects.toMatchObject({
        code: 'UNKNOWN',
      });
    }
    expect(fs.readFileSync(stored, 'utf8')).toBe('aac');
    expect(fs.existsSync(libraryName)).toBe(true);

    await files.discardTemp(tmp);
    expect(fs.existsSync(tmp)).toBe(false);
  });
});
