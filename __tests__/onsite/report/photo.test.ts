/**
 * @jest-environment node
 *
 * A photo from the camera to the capture folder: the resizer is the root mock
 * (it writes a real file, named as the library names it); the capture folder
 * is the phone's real one (`createOnsiteFiles` over Node's fs).
 */
import fs from 'fs';
import path from 'path';
import { PHOTO_MAX_SIDE, PHOTO_QUALITY } from '~/features/reports/media';
import { MediaKind } from '~/features/reports/types';
import {
  keepShot,
  PhotoError,
  PhotoProblem,
  shrinkPhoto,
} from '../../../src/onsite/report/photo';
import {
  createCaptureKeeper,
  KeepStatus,
} from '../../../src/onsite/report/capture-keeper';
import { nodeFileSystem } from '../../../test-support/node-files';
import { OWNER } from '../../../test-support/outbox-rules';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

interface ResizerFake {
  __fail(error: Error | null): void;
  __calls(): unknown[][];
  __reset(): void;
}
interface CameraFake {
  __cacheDir(): string;
  __reset(): void;
}
const resizer: ResizerFake = require('react-native-image-resizer');
const camera: CameraFake = require('react-native-vision-camera');

let phone: Phone;

/** A shot where the camera leaves it when it ignores the folder it was given: its own cache. */
function shotInCache(name = 'mrousavy1.jpg'): string {
  const file = path.join(camera.__cacheDir(), name);
  fs.writeFileSync(file, 'full-size jpeg');
  return file;
}

function tmpFiles(): string[] {
  const dir = path.join(phone.docs, 'onsite', 'tmp');
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

const deps = () => ({ files: phone.files, fs: nodeFileSystem });

beforeEach(() => {
  phone = newPhone();
  resizer.__reset();
  camera.__reset();
});

describe('shrinkPhoto', () => {
  it('photos are shrunk to 1600 px at quality 72', async () => {
    const dir = await phone.files.prepareTmpDir();
    const source = path.join(dir, 'm1_original');
    fs.writeFileSync(source, 'full-size jpeg');

    const shrunk = await shrinkPhoto(source, dir);

    expect(resizer.__calls()).toEqual([
      [
        `file://${source}`,
        PHOTO_MAX_SIDE,
        PHOTO_MAX_SIDE,
        'JPEG',
        Math.round(PHOTO_QUALITY * 100),
        0,
        dir,
        false, // keepMeta: no EXIF, so no GPS
        { mode: 'contain', onlyScaleDown: true },
      ],
    ]);
    expect([PHOTO_MAX_SIDE, Math.round(PHOTO_QUALITY * 100)]).toEqual([
      1600, 72,
    ]);
    expect(shrunk).toEqual({
      path: path.join(dir, 'resized-1.JPEG'),
      size: Buffer.byteLength('shrunk jpeg'),
      mime: 'image/jpeg',
    });
  });
});

describe('keepShot', () => {
  it('a photo is moved out of the camera’s cache at once, shrunk, and left exactly at tmpPathFor(id)', async () => {
    const shot = shotInCache();

    const photo = await keepShot(shot, 'm1', deps());

    expect(photo).toEqual({
      kind: MediaKind.PHOTO,
      mediaId: 'm1',
      tmpPath: phone.files.tmpPathFor('m1'),
      mime: 'image/jpeg',
    });
    // Out of the purgeable cache; the shrunk copy is the capture; the original is let go.
    expect(fs.existsSync(shot)).toBe(false);
    expect(fs.readFileSync(photo.tmpPath, 'utf8')).toBe('shrunk jpeg');
    expect(tmpFiles()).toEqual(['m1']);
    // The resizer read our copy, never the camera's.
    expect(resizer.__calls()[0][0]).toBe(
      `file://${phone.files.tmpPathFor('m1_original')}`,
    );
  });

  it('a file:// path from the camera (iOS) is taken as the file it names', async () => {
    const shot = shotInCache();
    const photo = await keepShot(`file://${shot}`, 'm1', deps());
    expect(fs.existsSync(photo.tmpPath)).toBe(true);
    expect(fs.existsSync(shot)).toBe(false);
  });

  it('a photo the phone cannot shrink keeps its full-size copy in the capture folder, and says to take another', async () => {
    resizer.__fail(
      new Error(
        'Unable to resize image. Most likely due to not enough memory.',
      ),
    );
    const shot = shotInCache();

    const failure = await keepShot(shot, 'm1', deps()).catch(
      (err: unknown) => err,
    );

    expect(failure).toBeInstanceOf(PhotoError);
    expect((failure as PhotoError).problem).toBe(PhotoProblem.NOT_SHRUNK);
    expect((failure as PhotoError).message).toBe(
      'No se pudo procesar la foto. Toma otra.',
    );
    expect(tmpFiles()).toEqual(['m1_original']);
  });

  it('a shot that cannot be moved is told as not kept, and nothing is deleted', async () => {
    const shot = shotInCache();
    const failure = await keepShot(shot, 'm1', {
      files: phone.files,
      fs: {
        moveFile: async () => {
          throw new Error('ENOSPC: no space left on device');
        },
      },
    }).catch((err: unknown) => err);

    expect((failure as PhotoError).problem).toBe(PhotoProblem.NOT_KEPT);
    expect(fs.existsSync(shot)).toBe(true);
  });

  it('the photo goes into the outbox from tmpPathFor(id), moved before saveFile, with its own type', async () => {
    const photo = await keepShot(shotInCache(), 'm1', deps());
    const keeper = createCaptureKeeper({
      open: () => ({ store: phone.unbound, files: phone.files }),
      afterCapture: async () => undefined,
      freeBytes: async () => null,
    });

    const kept = await keeper.keep(photo, {
      ownerId: OWNER,
      projectId: 'p1',
      location: null,
      startedAt: new Date('2026-12-01T15:00:00.000Z'),
    });

    expect(kept.status).toBe(KeepStatus.KEPT);
    const blob = await phone.as(OWNER).readBlob('m1');
    expect(blob?.mime).toBe('image/jpeg');
    expect(blob?.uri.endsWith('/onsite/media/m1.jpg')).toBe(true);
    expect(tmpFiles()).toEqual([]);
  });
});
