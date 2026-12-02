/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { createOnsiteFiles } from '../../../src/onsite/outbox/files';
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
});
