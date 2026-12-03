/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { AppError } from '~/core/errors';
import type {
  OutboxEntry,
  OutboxMedia,
  ReportsGateway,
} from '~/features/reports/outbox';
import {
  noteCapture,
  pruneOutbox,
  SkipReason,
  skippedNotices,
  SyncStage,
  syncOutbox,
} from '~/features/reports/outbox';
import { MediaKind } from '~/features/reports/types';
import { CaptureExtension } from '../../../src/onsite/outbox/files';
import type { FileSystem } from '../../../src/onsite/outbox/files';
import type { RunStatement } from '../../../src/onsite/outbox/sql';
import type { NativeFile } from '../../../src/onsite/outbox/sqlite-store';
import {
  createSqliteLease,
  OUTBOX_LEASE_TTL_MS,
} from '../../../src/onsite/outbox/lease';
import type { FencedOutboxView } from '../../../src/onsite/outbox/sqlite-store';
import { NotYourReportError } from '../../../src/onsite/outbox/sqlite-store';
import { nodeFileSystem } from '../../../test-support/node-files';
import {
  entry,
  OWNER,
  REVIEWED_OUTCOME,
  submission,
} from '../../../test-support/outbox-rules';
import { newPhone, pathOf } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const NOW = new Date('2026-11-27T21:00:00.000Z');
/** More than OUTBOX_RETENTION_DAYS after the reports below. */
const MUCH_LATER = '2026-12-31';

const voiceNote = (id: string, uploaded = false): OutboxMedia => ({
  id,
  kind: MediaKind.AUDIO,
  mime: 'audio/mp4',
  uploaded,
});
const photo = (id: string, uploaded = false): OutboxMedia => ({
  id,
  kind: MediaKind.PHOTO,
  mime: 'image/jpeg',
  uploaded,
});

async function get(phone: Phone, id: string) {
  return (await phone.store.list()).find(item => item.submission.id === id);
}

/** A capture as the screen saves it (`useOutbox().addCapture`): the file first, then the entry. */
async function capture(
  phone: Phone,
  reportId: string,
  media: OutboxMedia,
  content = `audio ${media.id}`,
  at = NOW,
): Promise<NativeFile> {
  const kept = await phone.store.saveFile(
    media.id,
    reportId,
    phone.captureFile(media.id, content),
    media.mime,
  );
  await phone.store.update(reportId, item => {
    item.media.push(media);
    noteCapture(item, at);
  });
  return kept;
}

/** A report with something said, a voice note and a photo, finished: every step runs. */
async function seedFullReport(phone: Phone): Promise<void> {
  await phone.store.save(
    entry('r1', '2026-11-27T12:00:00.000Z', {
      residentText: 'Hoy éramos 4.',
      needsReview: true,
      review: null,
      capturing: false,
    }),
  );
  await capture(phone, 'r1', voiceNote('m1'));
  await capture(phone, 'r1', photo('m2'), 'jpeg');
  await phone.store.update('r1', item => {
    item.capturing = false;
  });
}

/** A server that keeps one copy per id, as Klima's does, and counts what it was sent. */
function idempotentServer() {
  const seen = {
    reports: new Map<string, number>(),
    media: new Map<string, number>(),
    posts: new Map<string, number>(),
  };
  const bump = (map: Map<string, number>, id: string) =>
    map.set(id, (map.get(id) ?? 0) + 1);
  const gateway: ReportsGateway<NativeFile> = {
    submit: async report => {
      bump(seen.reports, report.id);
    },
    uploadMedia: async (_reportId, media, file) => {
      // What is sent is the stored file itself, readable where the store said it is.
      expect(fs.existsSync(pathOf(file.uri))).toBe(true);
      bump(seen.media, media.id);
    },
    review: async () => REVIEWED_OUTCOME,
    publish: async reportId => {
      bump(seen.posts, reportId);
    },
  };
  return { gateway, seen };
}

class Killed extends Error {
  constructor() {
    super('la app se cerró');
  }
}

/**
 * The app dies at the `killAt`-th statement or file operation, whichever it
 * is: nothing after it runs, and what was not committed is gone at restart.
 */
function dyingAt(killAt: number) {
  let ops = 0;
  let dead = false;
  const step = () => {
    if (dead) throw new Killed();
    ops += 1;
    if (ops === killAt) {
      dead = true;
      throw new Killed();
    }
  };
  const run =
    (inner: RunStatement): RunStatement =>
    (sql, params) => {
      step();
      return inner(sql, params);
    };
  const files: FileSystem = {
    mkdir: async dir => {
      step();
      return nodeFileSystem.mkdir(dir);
    },
    moveFile: async (from, to) => {
      step();
      return nodeFileSystem.moveFile(from, to);
    },
    exists: async file => {
      step();
      return nodeFileSystem.exists(file);
    },
    unlink: async file => {
      step();
      return nodeFileSystem.unlink(file);
    },
    stat: async file => {
      step();
      return nodeFileSystem.stat(file);
    },
  };
  return { run, fs: files, ops: () => ops, dead: () => dead };
}

/**
 * Runs `work` on a phone that dies part-way. The store may swallow the death
 * of a file operation it treats as best effort (a delete it retries later), so
 * the work may also end quietly — the phone is dead either way.
 */
async function untilKilled(
  dying: ReturnType<typeof dyingAt>,
  work: Promise<unknown>,
): Promise<void> {
  try {
    await work;
  } catch (err) {
    // The store wraps a failed row write; the death is its cause.
    const cause = err instanceof Error ? err.cause : undefined;
    if (!(err instanceof Killed) && !(cause instanceof Killed)) throw err;
  }
  expect(dying.dead()).toBe(true);
}

/** How many statements and file operations `work` takes on a phone that never dies. */
async function countOps(
  prepare: (phone: Phone) => Promise<void>,
  work: (phone: Phone) => Promise<unknown>,
): Promise<number> {
  const counting = dyingAt(Number.POSITIVE_INFINITY);
  const phone = newPhone();
  await prepare(phone);
  const counted = phone.restart({ run: counting.run, fs: counting.fs });
  await work(counted);
  counted.connection.close();
  return counting.ops();
}

/** Every copy of a recording on the phone: the temporary file and/or the outbox's. */
function copiesOf(phone: Phone, tmp: string, mediaId: string): string[] {
  const kept = path.join(phone.docs, 'onsite', 'media');
  return [tmp, path.join(kept, `${mediaId}.m4a`)].filter(file =>
    fs.existsSync(file),
  );
}

/** A statement runner that fails every insert of a file row: the phone is full. */
const fullDisk =
  (inner: RunStatement): RunStatement =>
  (sql, params) => {
    if (sql.startsWith('INSERT INTO outbox_files')) {
      throw new Error('database or disk is full');
    }
    return inner(sql, params);
  };

function filesOnDisk(phone: Phone): string[] {
  const dir = path.join(phone.docs, 'onsite', 'media');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

describe('createSqliteOutboxStore: what onsite.db adds to the port', () => {
  it('keeps a capture under Documents/onsite/media, by its id and the extension of its type', async () => {
    const phone = newPhone();
    await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));

    const audio = await capture(phone, 'r1', voiceNote('m1'), 'abc');
    const image = await capture(phone, 'r1', photo('m2'), 'jpeg');

    expect(audio).toEqual({
      uri: `file://${phone.docs}/onsite/media/m1.m4a`,
      size: 3,
      mime: 'audio/mp4',
    });
    expect(image.uri).toBe(`file://${phone.docs}/onsite/media/m2.jpg`);
    expect(filesOnDisk(phone).sort()).toEqual(['m1.m4a', 'm2.jpg']);
  });

  describe('an entry never points at a file that was not stored', () => {
    it('refuses a new report that names a file it does not have, and keeps nothing of it', async () => {
      const phone = newPhone();

      await expect(
        phone.store.save(
          entry('r1', '2026-11-27T12:00:00.000Z', { media: [voiceNote('m1')] }),
        ),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await phone.store.list()).toEqual([]);
    });

    it('refuses a change that adds a file it does not have, and leaves the entry as it was', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      const before = await get(phone, 'r1');

      await expect(
        phone.store.update('r1', item => {
          item.media.push(voiceNote('never-saved'));
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await get(phone, 'r1')).toEqual(before);
    });

    it('refuses a file kept for another report', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      await phone.store.save(entry('r2', '2026-11-27T13:00:00.000Z'));
      await capture(phone, 'r1', voiceNote('m1'));

      await expect(
        phone.store.update('r2', item => {
          item.media.push(voiceNote('m1'));
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });
    });

    it('a file that could not be moved is not recorded', async () => {
      const phone = newPhone().restart({
        fs: {
          ...nodeFileSystem,
          moveFile: async () => {
            throw new Error('sin espacio');
          },
        },
      });

      await expect(
        phone.store.saveFile(
          'm1',
          'r1',
          phone.captureFile('m1', 'x'),
          'audio/mp4',
        ),
      ).rejects.toThrow('sin espacio');

      expect(await phone.store.readBlob('m1')).toBeNull();
    });

    it('a file of zero bytes is neither recorded nor left on disk', async () => {
      const phone = newPhone();

      await expect(
        phone.store.saveFile(
          'm1',
          'r1',
          phone.captureFile('m1', ''),
          'audio/mp4',
        ),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await phone.store.readBlob('m1')).toBeNull();
      expect(filesOnDisk(phone)).toEqual([]);
    });

    it('saving the same capture again keeps one file and gives the same one back', async () => {
      const phone = newPhone();
      const first = await phone.store.saveFile(
        'm1',
        'r1',
        phone.captureFile('m1', 'abc'),
        'audio/mp4',
      );

      const again = await phone.store.saveFile(
        'm1',
        'r1',
        phone.captureFile('m1-otra', 'abcdef'),
        'audio/mp4',
      );

      expect(again).toEqual(first);
      expect(filesOnDisk(phone)).toEqual(['m1.m4a']);
    });

    it('a name that could leave the folder is refused before anything is written', async () => {
      const phone = newPhone();

      await expect(
        phone.store.saveFile(
          '../x',
          'r1',
          phone.captureFile('x', 'a'),
          'audio/mp4',
        ),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });
      expect(filesOnDisk(phone)).toEqual([]);
    });

    it('killed at any point while saving a capture, the entry names only files it has', async () => {
      const prepare = async (phone: Phone) => {
        await phone.store.save(
          entry('r1', '2026-11-27T12:00:00.000Z', {
            capturing: true,
            needsReview: true,
          }),
        );
        await capture(phone, 'r1', voiceNote('m1'));
      };
      const total = await countOps(prepare, phone =>
        capture(phone, 'r1', voiceNote('m2')),
      );
      expect(total).toBeGreaterThan(5);

      for (let killAt = 1; killAt <= total; killAt += 1) {
        const healthy = newPhone();
        await prepare(healthy);
        const dying = dyingAt(killAt);
        const doomed = healthy.restart({ run: dying.run, fs: dying.fs });
        await untilKilled(dying, capture(doomed, 'r1', voiceNote('m2')));

        const reopened = doomed.restart();
        const stored = await get(reopened, 'r1');
        for (const media of stored?.media ?? []) {
          expect([
            killAt,
            media.id,
            await reopened.store.readBlob(media.id),
          ]).toEqual([
            killAt,
            media.id,
            expect.objectContaining({ mime: 'audio/mp4' }),
          ]);
        }
        // Whatever made it in goes out whole: nothing is sent as lost.
        const { gateway, seen } = idempotentServer();
        await syncOutbox(reopened.store, gateway, OWNER, NOW);
        const after = await get(reopened, 'r1');
        expect(after?.media.filter(media => media.skipped)).toEqual([]);
        expect([...seen.media.keys()].sort()).toEqual(
          (after?.media ?? []).map(media => media.id).sort(),
        );
      }
    });

    it('killed at any point while saving a capture, saving it again with the same temporary file keeps the recording', async () => {
      // The screen offers «Reintentar» with the capture it still holds: the
      // same media id and the same temporary path, after the app is reopened.
      const content = 'la única copia de la grabación';
      const prepare = async (phone: Phone) => {
        await phone.store.save(
          entry('r1', '2026-11-27T12:00:00.000Z', {
            capturing: true,
            needsReview: true,
          }),
        );
      };
      const save = (phone: Phone, tmp: string) =>
        phone.store.saveFile('m2', 'r1', tmp, 'audio/mp4');
      const total = await countOps(prepare, phone =>
        save(phone, phone.captureFile('m2', content)),
      );
      expect(total).toBeGreaterThan(5);

      for (let killAt = 1; killAt <= total; killAt += 1) {
        const healthy = newPhone();
        await prepare(healthy);
        const tmp = healthy.captureFile('m2', content);
        const dying = dyingAt(killAt);
        const doomed = healthy.restart({ run: dying.run, fs: dying.fs });
        await untilKilled(dying, save(doomed, tmp));
        // Whatever the kill point, the recording is on the disk somewhere.
        expect([killAt, copiesOf(doomed, tmp, 'm2').length > 0]).toEqual([
          killAt,
          true,
        ]);

        const reopened = doomed.restart();
        const kept = await save(reopened, tmp);

        expect([killAt, kept.size]).toEqual([
          killAt,
          Buffer.byteLength(content),
        ]);
        expect(fs.readFileSync(pathOf(kept.uri), 'utf8')).toBe(content);
        expect(await reopened.store.readBlob('m2')).toEqual(kept);
        // And an entry can now name it: the report goes out with the recording.
        await reopened.store.update('r1', item => {
          item.media.push(voiceNote('m2'));
        });
      }
    });
  });

  describe('a recording is never deleted because its row could not be written', () => {
    it('a row insert that fails keeps the recording for Reintentar', async () => {
      const healthy = newPhone();
      const tmp = healthy.captureFile('m1', 'una grabación');
      const full = healthy.restart({ run: fullDisk });

      await expect(
        full.store.saveFile('m1', 'r1', tmp, 'audio/mp4'),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      // The bytes are somewhere the person can still send them from.
      expect(copiesOf(full, tmp, 'm1')).not.toEqual([]);
      // Space freed: «Reintentar» saves it, with the same capture.
      const later = full.restart();
      const kept = await later.store.saveFile('m1', 'r1', tmp, 'audio/mp4');
      expect(kept.size).toBe(Buffer.byteLength('una grabación'));
      expect(fs.readFileSync(pathOf(kept.uri), 'utf8')).toBe('una grabación');
      expect(await later.store.readBlob('m1')).toEqual(kept);
    });

    it('when the file cannot even be moved back, it stays where it is and Reintentar still saves it', async () => {
      const healthy = newPhone();
      const tmp = healthy.captureFile('m1', 'una grabación');
      let moves = 0;
      const full = healthy.restart({
        run: fullDisk,
        fs: {
          ...nodeFileSystem,
          moveFile: async (from, to) => {
            moves += 1;
            // The first move lands; moving it back fails too.
            if (moves > 1) throw new Error('sin permiso');
            return nodeFileSystem.moveFile(from, to);
          },
        },
      });

      await expect(
        full.store.saveFile('m1', 'r1', tmp, 'audio/mp4'),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(copiesOf(full, tmp, 'm1')).toEqual([
        path.join(full.docs, 'onsite', 'media', 'm1.m4a'),
      ]);
      const later = full.restart();
      const kept = await later.store.saveFile('m1', 'r1', tmp, 'audio/mp4');
      expect(fs.readFileSync(pathOf(kept.uri), 'utf8')).toBe('una grabación');
      expect(kept.size).toBe(Buffer.byteLength('una grabación'));
    });

    it('a recording whose row cannot be written goes back to onsite/tmp, and nothing is left in onsite/media', async () => {
      const healthy = newPhone();
      const mine = healthy.captureFile('m1', 'dentro de tmp');
      const full = healthy.restart({ run: fullDisk });

      await expect(
        full.store.saveFile('m1', 'r1', mine, 'audio/mp4'),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(fs.readFileSync(mine, 'utf8')).toBe('dentro de tmp');
      expect(filesOnDisk(full)).toEqual([]);
      const later = full.restart();
      const kept = await later.store.saveFile('m1', 'r1', mine, 'audio/mp4');
      expect(fs.readFileSync(pathOf(kept.uri), 'utf8')).toBe('dentro de tmp');
    });

    it('the capture folder is under Documents and excluded from the cloud backup', async () => {
      const made: Array<{ dir: string; excluded?: boolean }> = [];
      const phone = newPhone({
        fs: {
          ...nodeFileSystem,
          mkdir: async (dir, options) => {
            made.push({ dir, excluded: options?.NSURLIsExcludedFromBackupKey });
            return nodeFileSystem.mkdir(dir, options);
          },
        },
      });

      const dir = await phone.files.prepareTmpDir();

      expect(dir).toBe(path.join(phone.docs, 'onsite', 'tmp'));
      expect(made).toEqual([{ dir, excluded: true }]);
      expect(phone.files.tmpPathFor('abc-123')).toBe(`${dir}/abc-123`);
      expect(() => phone.files.tmpPathFor('../x')).toThrow();
    });

    it('when a row exists its recorded size decides: a short file with no new capture is left alone and reported missing', async () => {
      const phone = newPhone();
      const first = await phone.store.saveFile(
        'm1',
        'r1',
        phone.captureFile('m1', 'abcdef'),
        'audio/mp4',
      );
      fs.writeFileSync(pathOf(first.uri), 'abc'); // truncated by a power cut

      await expect(
        phone.store.saveFile('m1', 'r1', '/no/hay/captura.m4a', 'audio/mp4'),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(fs.readFileSync(pathOf(first.uri), 'utf8')).toBe('abc');
      expect(
        phone.db.execute('SELECT size_bytes FROM outbox_files').rows,
      ).toEqual([{ size_bytes: 6 }]);
      expect(await phone.store.readBlob('m1')).toBeNull();
    });

    describe('only a file inside onsite/tmp is a capture: nothing else is ever moved or deleted', () => {
      async function phoneWithTwoRecordings() {
        const phone = newPhone();
        const first = await phone.store.saveFile(
          'm1',
          'r1',
          phone.captureFile('m1', 'primera'),
          'audio/mp4',
        );
        const second = await phone.store.saveFile(
          'm2',
          'r1',
          phone.captureFile('m2', 'segunda'),
          'audio/mp4',
        );
        const foreign = path.join(phone.docs, 'registros');
        fs.mkdirSync(foreign);
        fs.writeFileSync(path.join(foreign, 'asistencia.db'), 'de otro módulo');
        const tmpDir = path.join(phone.docs, 'onsite', 'tmp');
        fs.mkdirSync(path.join(tmpDir, 'sub', 'dir'), { recursive: true });
        fs.writeFileSync(path.join(tmpDir, 'sub', 'dir', 'x'), 'x');
        const alias = path.join(path.dirname(phone.docs), 'Alias');
        fs.symlinkSync(phone.docs, alias);
        return { phone, first, second, foreign, tmpDir, alias };
      }

      it('refuses, and deletes nothing, for a folder, a parent, an alias, a foreign folder or a nested path', async () => {
        const { phone, first, second, foreign, tmpDir, alias } =
          await phoneWithTwoRecordings();
        const media = path.join(phone.docs, 'onsite', 'media');
        const everything = () => [
          ...fs.readdirSync(media).sort(),
          fs.readFileSync(path.join(foreign, 'asistencia.db'), 'utf8'),
          fs.existsSync(path.join(tmpDir, 'sub', 'dir', 'x')),
        ];
        const before = everything();

        for (const bad of [
          media,
          `${media}/`,
          path.join(phone.docs, 'onsite'),
          phone.docs,
          `${phone.docs}/`,
          pathOf(first.uri),
          path.join(alias, 'onsite', 'media', 'm1.m4a'),
          foreign,
          path.join(foreign, 'asistencia.db'),
          path.join(tmpDir, 'sub', 'dir'),
          path.join(tmpDir, 'sub', 'dir', 'x'),
          tmpDir,
          `${tmpDir}/`,
          `${tmpDir}/../media/m1.m4a`,
          `${tmpDir}/./m9`,
          `${tmpDir}//m9`,
          '',
        ]) {
          await expect(
            phone.store.saveFile('m9', 'r1', bad, 'audio/mp4'),
          ).rejects.toMatchObject({ code: 'UNKNOWN' });
          // The same, for a recording that is already stored: no cleanup of "the redundant capture".
          await expect(
            phone.store.saveFile('m1', 'r1', bad, 'audio/mp4'),
          ).rejects.toMatchObject({ code: 'UNKNOWN' });
        }

        expect(everything()).toEqual(before);
        expect(fs.readFileSync(pathOf(first.uri), 'utf8')).toBe('primera');
        expect(fs.readFileSync(pathOf(second.uri), 'utf8')).toBe('segunda');
      });

      it('a folder at a path that looks like a capture is refused without being removed or moved', async () => {
        const { phone } = await phoneWithTwoRecordings();
        const folder = phone.files.tmpPathFor('carpeta');
        fs.mkdirSync(folder);
        fs.writeFileSync(path.join(folder, 'dentro'), 'dentro');

        await expect(
          phone.store.saveFile('m9', 'r1', folder, 'audio/mp4'),
        ).rejects.toMatchObject({ code: 'UNKNOWN' });
        // Already stored and whole: nothing to save, and the folder is not "cleaned up".
        await phone.store.saveFile('m1', 'r1', folder, 'audio/mp4');

        expect(fs.readFileSync(path.join(folder, 'dentro'), 'utf8')).toBe(
          'dentro',
        );
        expect(filesOnDisk(phone).sort()).toEqual(['m1.m4a', 'm2.m4a']);
      });

      it('isCaptureTmp accepts exactly one safe name directly under onsite/tmp, with no extension or the one a recording needs', () => {
        const phone = newPhone();
        const dir = path.join(phone.docs, 'onsite', 'tmp');
        expect(phone.files.isCaptureTmp(phone.files.tmpPathFor('abc-1'))).toBe(
          true,
        );
        expect(
          phone.files.isCaptureTmp(
            phone.files.tmpPathFor('abc-1', CaptureExtension.M4A),
          ),
        ).toBe(true);
        for (const bad of [
          dir,
          `${dir}/`,
          `${dir}/a/b`,
          `${dir}/a/`,
          `${dir}/a b`,
          `${dir}/.hidden`,
          `${dir}/../tmp/a`,
          // What a library names its own files: never a capture.
          `${dir}/a.jpg`,
          `${dir}/a.JPEG`,
          `${dir}/mrousavy123.jpg`,
          `${dir}/a.M4A`,
          `${dir}/a.m4a.m4a`,
          `${dir}/a..m4a`,
          `${dir}/.m4a`,
          `${dir}/a.`,
          `${dir}/a.m4a/`,
          `${dir}/a.m4a/b`,
          `${dir}/../media/a.m4a`,
        ]) {
          expect([bad, phone.files.isCaptureTmp(bad)]).toEqual([bad, false]);
        }
      });

      it('a recording kept under its extension is stored like any capture, and named by its type', async () => {
        const phone = newPhone();
        const tmp = phone.files.tmpPathFor('m1', CaptureExtension.M4A);
        expect(tmp).toBe(path.join(phone.docs, 'onsite', 'tmp', 'm1.m4a'));
        fs.mkdirSync(path.dirname(tmp), { recursive: true });
        fs.writeFileSync(tmp, 'aac');

        const kept = await phone.store.saveFile('m1', 'r1', tmp, 'audio/mp4');

        expect(pathOf(kept.uri)).toBe(
          path.join(phone.docs, 'onsite', 'media', 'm1.m4a'),
        );
        expect(fs.existsSync(tmp)).toBe(false);
        // An extension that is not a capture's is refused before building any path.
        expect(() =>
          phone.files.tmpPathFor('m1', 'jpg' as CaptureExtension),
        ).toThrow();
      });
    });

    it('a retry after the file landed but its row did not keeps that file', async () => {
      // The file is in the outbox, the temporary one is gone, no row.
      const phone = newPhone();
      const tmp = phone.captureFile('m1', 'única copia');
      const media = path.join(phone.docs, 'onsite', 'media');
      fs.mkdirSync(media, { recursive: true });
      fs.renameSync(tmp, path.join(media, 'm1.m4a'));

      const kept = await phone.store.saveFile('m1', 'r1', tmp, 'audio/mp4');

      expect(fs.readFileSync(pathOf(kept.uri), 'utf8')).toBe('única copia');
      expect(kept.size).toBe(Buffer.byteLength('única copia'));
      expect(await phone.store.readBlob('m1')).toEqual(kept);
    });

    it('with neither the temporary file nor the stored one, saving says so and records nothing', async () => {
      const phone = newPhone();

      await expect(
        phone.store.saveFile(
          'm1',
          'r1',
          phone.files.tmpPathFor('nada'),
          'audio/mp4',
        ),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await phone.store.readBlob('m1')).toBeNull();
    });

    it('a capture already stored removes the redundant new temporary file, once it has checked the stored one', async () => {
      const phone = newPhone();
      const first = await phone.store.saveFile(
        'm1',
        'r1',
        phone.captureFile('m1', 'abc'),
        'audio/mp4',
      );
      const again = phone.captureFile('m1-otra', 'abc');

      await phone.store.saveFile('m1', 'r1', again, 'audio/mp4');

      expect(fs.existsSync(again)).toBe(false);
      expect(fs.readFileSync(pathOf(first.uri), 'utf8')).toBe('abc');
    });

    it('a stored file that is no longer whole is replaced by the new capture', async () => {
      const phone = newPhone();
      const first = await phone.store.saveFile(
        'm1',
        'r1',
        phone.captureFile('m1', 'abcdef'),
        'audio/mp4',
      );
      fs.writeFileSync(pathOf(first.uri), 'abc'); // truncated by a power cut
      const again = phone.captureFile('m1-otra', 'abcdef');

      const kept = await phone.store.saveFile('m1', 'r1', again, 'audio/mp4');

      expect(kept.size).toBe(6);
      expect(fs.readFileSync(pathOf(kept.uri), 'utf8')).toBe('abcdef');
    });
  });

  describe('a view bound to one person: nobody reads or touches another one’s reports', () => {
    /** Ana's report with a recording, and Beto's, on one phone. */
    async function sharedPhone() {
      const phone = newPhone();
      await phone.store.save(entry('ana-1', '2026-11-27T12:00:00.000Z'));
      await capture(phone, 'ana-1', voiceNote('ana-m1'), 'de ana');
      await phone
        .as('beto')
        .save(entry('beto-1', '2026-11-27T13:00:00.000Z', { ownerId: 'beto' }));
      const betoFile = await phone
        .as('beto')
        .saveFile(
          'beto-m1',
          'beto-1',
          phone.captureFile('beto-m1', 'de beto'),
          'audio/mp4',
        );
      await phone.as('beto').update('beto-1', item => {
        item.media.push(voiceNote('beto-m1'));
      });
      return { phone, betoFile };
    }

    it('adopting moves what an account kept under its own id to the person it holds, once and only that: the others’ stay theirs', async () => {
      const { phone } = await sharedPhone();

      // Ana's account (kept under its id «ana») is now known to hold the person «persona-ana».
      expect(await phone.unbound.adoptOwner('ana', 'persona-ana')).toBe(1);
      expect(await phone.unbound.adoptOwner('ana', 'persona-ana')).toBe(0);
      expect(await phone.unbound.adoptOwner('persona-ana', 'persona-ana')).toBe(0);

      expect((await phone.store.list()).map(i => i.submission.id)).toEqual([]);
      const hers = await phone.unbound.forOwner('persona-ana').list();
      expect(hers.map(i => i.submission.id)).toEqual(['ana-1']);
      expect(hers[0]?.ownerId).toBe('persona-ana');
      // Her recording went with her report, and Beto's are as they were.
      expect(await phone.unbound.forOwner('persona-ana').pending()).toHaveLength(1);
      expect((await phone.as('beto').list()).map(i => i.submission.id)).toEqual(['beto-1']);
      expect(await phone.unbound.othersWaiting('persona-ana')).toBe(1);
    });

    it('a person on another account of hers, bound to the same person, sees them and nobody else does', async () => {
      const { phone } = await sharedPhone();
      await phone.unbound.adoptOwner('ana', 'persona-ana');
      // A different person on the same phone, however she entered, reads none of them.
      expect(await phone.unbound.forOwner('persona-beto').list()).toEqual([]);
      await expect(
        phone.unbound.forOwner('persona-beto').update('ana-1', item => {
          item.lastError = 'x';
        }),
      ).rejects.toThrow();
    });

    it('lists and queues only its own person’s reports', async () => {
      const { phone } = await sharedPhone();

      expect((await phone.store.list()).map(i => i.submission.id)).toEqual([
        'ana-1',
      ]);
      expect((await phone.store.pending()).map(i => i.submission.id)).toEqual([
        'ana-1',
      ]);
      expect((await phone.as('beto').list()).map(i => i.submission.id)).toEqual(
        ['beto-1'],
      );
    });

    it('refuses to update, remove, read or save a file of another person’s report, and changes nothing', async () => {
      const { phone, betoFile } = await sharedPhone();
      await phone.as('beto').update('beto-1', item => {
        item.media[0].uploaded = true;
        item.stage = SyncStage.DONE;
      });
      const before = await phone.as('beto').list();
      const diskBefore = filesOnDisk(phone).sort();
      const stray = phone.captureFile('x', 'zzz');

      await expect(
        phone.store.update('beto-1', item => {
          item.lastError = 'ana escribió aquí';
        }),
      ).rejects.toBeInstanceOf(NotYourReportError);
      await expect(phone.store.remove('beto-1')).rejects.toBeInstanceOf(
        NotYourReportError,
      );
      await expect(phone.store.readBlob('beto-m1')).rejects.toBeInstanceOf(
        NotYourReportError,
      );
      await expect(phone.store.removeBlob('beto-m1')).rejects.toBeInstanceOf(
        NotYourReportError,
      );
      await expect(
        phone.store.saveFile('beto-m2', 'beto-1', stray, 'audio/mp4'),
      ).rejects.toBeInstanceOf(NotYourReportError);
      await expect(
        phone.store.save(
          entry('beto-2', '2026-11-27T14:00:00.000Z', { ownerId: 'beto' }),
        ),
      ).rejects.toBeInstanceOf(NotYourReportError);

      expect(await phone.as('beto').list()).toEqual(before);
      expect(filesOnDisk(phone).sort()).toEqual(diskBefore);
      expect(fs.existsSync(stray)).toBe(true);
      expect(fs.existsSync(pathOf(betoFile.uri))).toBe(true);
    });

    it('a refusal never touches the disk', async () => {
      const { phone } = await sharedPhone();
      const touched: string[] = [];
      const watching = phone.restart({
        fs: {
          mkdir: async (dir, options) => {
            touched.push('mkdir');
            return nodeFileSystem.mkdir(dir, options);
          },
          moveFile: async (from, to) => {
            touched.push('moveFile');
            return nodeFileSystem.moveFile(from, to);
          },
          exists: async file => {
            touched.push('exists');
            return nodeFileSystem.exists(file);
          },
          unlink: async file => {
            touched.push('unlink');
            return nodeFileSystem.unlink(file);
          },
          stat: async file => {
            touched.push('stat');
            return nodeFileSystem.stat(file);
          },
        },
      });

      await expect(watching.store.readBlob('beto-m1')).rejects.toThrow();
      await expect(
        watching.store.saveFile(
          'beto-m2',
          'beto-1',
          watching.captureFile('y', 'y'),
          'audio/mp4',
        ),
      ).rejects.toThrow();
      await expect(watching.store.removeBlob('beto-m1')).rejects.toThrow();

      expect(touched).toEqual([]);
    });

    it('a change to a report that is gone is a no-op, as in the port', async () => {
      const phone = newPhone();
      await expect(
        phone.store.update('nada', item => {
          item.lastError = 'x';
        }),
      ).resolves.toBeUndefined();
    });

    it('the store that is not bound to anyone gives out counts, never a report', async () => {
      const { phone } = await sharedPhone();

      expect(Object.keys(phone.unbound).sort()).toEqual([
        'adoptOwner',
        'damagedCount',
        'forOwner',
        'othersWaiting',
        'waitingCount',
      ]);
      expect(await phone.unbound.othersWaiting('ana')).toBe(1);
      expect(await phone.unbound.waitingCount()).toBe(2);
      for (const answer of [
        await phone.unbound.othersWaiting('ana'),
        await phone.unbound.waitingCount(),
        await phone.unbound.damagedCount(),
      ]) {
        expect(typeof answer).toBe('number');
      }
    });
  });

  describe('a run that holds the lease writes; one that lost it writes nothing', () => {
    async function twoRuntimes() {
      const base = newPhone();
      let now = Date.parse('2026-12-01T12:00:00.000Z');
      const clock = () => now;
      await base.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      await capture(base, 'r1', voiceNote('m1'), 'abc');
      // Two runtimes on one phone: two open connections to one file.
      const first = base.restart();
      const second = base.restart();
      const leaseA = createSqliteLease(first.db, clock);
      const leaseB = createSqliteLease(second.db, clock);
      const fenced = first.unbound
        .forOwner(OWNER)
        .fencedBy(leaseA.fence('run-a'));
      return {
        first,
        second,
        leaseA,
        leaseB,
        fenced,
        advance: (ms: number) => {
          now += ms;
        },
      };
    }

    it('a run that lost its lease writes nothing', async () => {
      const world = await twoRuntimes();
      expect(world.leaseA.acquire('run-a')).toBe(true);
      await world.fenced.update('r1', item => {
        item.lastError = 'primer paso';
      });

      // The clock jumped during a long upload: the lease lapsed and B took it.
      world.advance(OUTBOX_LEASE_TTL_MS);
      expect(world.leaseB.acquire('run-b')).toBe(true);
      const before = await world.second.store.list();
      const diskBefore = filesOnDisk(world.first).sort();

      await expect(
        world.fenced.update('r1', item => {
          item.lastError = 'segundo paso, ya sin turno';
          item.stage = SyncStage.DONE;
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });
      await expect(
        world.fenced.save(entry('r2', '2026-11-27T13:00:00.000Z')),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });
      await expect(world.fenced.remove('r1')).rejects.toMatchObject({
        code: 'UNKNOWN',
      });
      await expect(world.fenced.removeBlob('m1')).rejects.toMatchObject({
        code: 'UNKNOWN',
      });
      const tmp = world.first.captureFile('m2', 'otra');
      await expect(
        world.fenced.saveFile('m2', 'r1', tmp, 'audio/mp4'),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await world.second.store.list()).toEqual(before);
      expect(filesOnDisk(world.first).sort()).toEqual(diskBefore);
      expect(await world.second.store.readBlob('m2')).toBeNull();
      expect(fs.existsSync(tmp)).toBe(true);
      expect(await world.second.store.readBlob('m1')).not.toBeNull();
    });

    it('a run that loses the lease while it deletes leftover files does not remove the report', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-01T12:00:00.000Z'));
      await capture(phone, 'r1', photo('m1'), 'jpeg');
      await phone.store.update('r1', item => {
        item.media[0].uploaded = true;
        item.stage = SyncStage.DONE;
      });
      // Held for the first check, gone by the second.
      let checks = 0;
      const losing = phone.unbound
        .forOwner(OWNER)
        .fencedBy({ holds: () => (checks += 1) === 1 });

      await expect(losing.remove('r1')).rejects.toMatchObject({
        code: 'UNKNOWN',
      });

      expect((await get(phone, 'r1'))?.stage).toBe(SyncStage.DONE);
    });

    it('a frozen run that thaws after another run came and went cannot renew and writes nothing', async () => {
      const world = await twoRuntimes();
      world.leaseA.acquire('run-a');
      world.advance(OUTBOX_LEASE_TTL_MS + 1);
      expect(world.leaseB.acquire('run-b')).toBe(true);
      world.leaseB.release('run-b');
      const before = await world.second.store.list();

      expect(world.leaseA.renew('run-a')).toBe(false);
      await expect(
        world.fenced.update('r1', item => {
          item.media[0].skipped = SkipReason.MISSING;
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await world.second.store.list()).toEqual(before);
    });

    it('a function that must write under a lease cannot be handed the unfenced view', async () => {
      const world = await twoRuntimes();
      const needsFenced = (view: FencedOutboxView) => typeof view.list;

      needsFenced(world.fenced);
      // @ts-expect-error an unfenced view is not a FencedOutboxView
      needsFenced(world.first.store);
    });

    it('a run that renewed its lease keeps writing', async () => {
      const world = await twoRuntimes();
      world.leaseA.acquire('run-a');
      world.advance(OUTBOX_LEASE_TTL_MS - 1);
      expect(world.leaseA.renew('run-a')).toBe(true);
      world.advance(OUTBOX_LEASE_TTL_MS - 1);

      await world.fenced.update('r1', item => {
        item.lastError = 'sigue';
      });

      expect((await world.second.store.list())[0]?.lastError).toBe('sigue');
    });

    it('a run that never took the lease writes nothing', async () => {
      const world = await twoRuntimes();

      await expect(
        world.fenced.update('r1', item => {
          item.lastError = 'x';
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });
    });
  });

  describe('what the store keeps, and refuses to forget', () => {
    it('a file that is short on disk (a power cut) reads as missing, and is never uploaded', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      const whole = await capture(phone, 'r1', voiceNote('m1'), 'abcdef');
      await capture(phone, 'r1', photo('m2'), 'jpeg');
      fs.writeFileSync(pathOf(whole.uri), 'abc');

      expect(await phone.store.readBlob('m1')).toBeNull();
      const { gateway, seen } = idempotentServer();
      await syncOutbox(phone.store, gateway, OWNER, NOW);

      expect([...seen.media.keys()]).toEqual(['m2']);
      const stored = await get(phone, 'r1');
      expect(
        skippedNotices(stored ? [stored] : []).flatMap(n => n.reasons),
      ).toEqual([SkipReason.MISSING]);
    });

    it('saving a report that already exists is refused: a report is created once', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      await phone.store.update('r1', item => {
        item.residentText = 'lo que dijo';
      });
      const before = await get(phone, 'r1');

      await expect(
        phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z')),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await get(phone, 'r1')).toEqual(before);
    });

    it('no statement the store sends can rewrite an entry’s owner', async () => {
      const sent: string[] = [];
      const phone = newPhone({
        run: inner => (sql, params) => {
          sent.push(sql);
          return inner(sql, params);
        },
      });
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      await phone.store.update('r1', item => {
        item.lastError = 'x';
      });

      const updates = sent.filter(sql => /\bSET\b|ON CONFLICT/i.test(sql));
      expect(updates.length).toBeGreaterThan(0);
      expect(updates.filter(sql => /owner_id/.test(sql))).toEqual([]);
    });

    it('counts the rows it cannot read and leaves them on disk', async () => {
      const phone = newPhone();
      await phone.store.save(entry('good', '2026-11-27T12:00:00.000Z'));
      expect(await phone.unbound.damagedCount()).toBe(0);
      phone.db.execute(
        'INSERT INTO outbox_entries (report_id, owner_id, stage, captured_at, report_date, entry_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['bad', OWNER, SyncStage.PENDING, 'x', '2026-11-27', '{roto', 'x'],
      );

      expect(await phone.unbound.damagedCount()).toBe(1);
      expect(
        phone.db.execute('SELECT COUNT(*) AS n FROM outbox_entries').rows[0]?.n,
      ).toBe(2);
    });

    it('creates the outbox folder excluded from the cloud backup', async () => {
      const made: Array<{ dir: string; excluded?: boolean }> = [];
      const phone = newPhone({
        fs: {
          ...nodeFileSystem,
          mkdir: async (dir, options) => {
            made.push({ dir, excluded: options?.NSURLIsExcludedFromBackupKey });
            return nodeFileSystem.mkdir(dir, options);
          },
        },
      });

      await phone.store.saveFile(
        'm1',
        'r1',
        phone.captureFile('m1', 'abc'),
        'audio/mp4',
      );

      expect(made).toEqual([
        { dir: path.join(phone.docs, 'onsite', 'media'), excluded: true },
      ]);
    });
  });

  describe('update is atomic: a capture during a run is not erased', () => {
    it('a capture saved by another runtime while a run uploads is still there after the run', async () => {
      // The run and the screen, each on its own connection to the same file.
      const runner = newPhone();
      const minuteAgo = new Date(NOW.getTime() - 60_000);
      await runner.store.save(
        entry('r1', minuteAgo.toISOString(), {
          capturing: true,
          needsReview: true,
        }),
      );
      await capture(runner, 'r1', voiceNote('m1'), 'abc', minuteAgo);
      const screen = runner.restart();
      const run = runner.restart();
      const { gateway } = idempotentServer();

      await syncOutbox(
        run.store,
        {
          ...gateway,
          uploadMedia: async (reportId, media, file) => {
            await capture(screen, 'r1', voiceNote('m2'));
            await gateway.uploadMedia(reportId, media, file);
          },
        },
        OWNER,
        NOW,
      );

      const stored = await get(screen, 'r1');
      expect(stored?.media.map(media => [media.id, media.uploaded])).toEqual([
        ['m1', true],
        ['m2', false],
      ]);
      expect(stored?.needsReview).toBe(true);
    });

    it('changes asked for at the same moment all land: none writes over another', async () => {
      // The screen and the run do not wait for each other; each change reads
      // the entry as it is when it applies, never a copy read before.
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      const ids = Array.from({ length: 20 }, (_, i) => `sent-${i}`);

      await Promise.all(
        ids.map(id =>
          phone.store.update('r1', item => {
            item.media.push(voiceNote(id, true));
          }),
        ),
      );

      expect((await get(phone, 'r1'))?.media.map(media => media.id)).toEqual(
        ids,
      );
    });

    it('a change that fails half-way leaves the entry as it was', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      const before = await get(phone, 'r1');

      await expect(
        phone.store.update('r1', item => {
          item.stage = SyncStage.DONE;
          throw new Error('a mitad');
        }),
      ).rejects.toThrow('a mitad');

      expect(await get(phone, 'r1')).toEqual(before);
    });

    it('a change that waits is refused instead of landing after the write', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
      const before = await get(phone, 'r1');

      await expect(
        phone.store.update('r1', async item => {
          item.stage = SyncStage.DONE;
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await get(phone, 'r1')).toEqual(before);
    });

    it('an entry never changes owner', async () => {
      const phone = newPhone();
      await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));

      await expect(
        phone.store.update('r1', item => {
          item.ownerId = 'beto';
        }),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });
      await expect(
        phone.store.save(
          entry('r1', '2026-11-27T12:00:00.000Z', { ownerId: 'beto' }),
        ),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect((await get(phone, 'r1'))?.ownerId).toBe(OWNER);
    });
  });

  it('files are found again after the container path changes', async () => {
    // iOS moves the app's container on update: the old absolute path is gone.
    const before = newPhone();
    await before.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
    await capture(before, 'r1', voiceNote('m1'), 'abc');
    const movedDocs = path.join(
      path.dirname(before.docs),
      'NewContainer',
      'Documents',
    );
    fs.mkdirSync(path.dirname(movedDocs), { recursive: true });
    fs.renameSync(before.docs, movedDocs);

    const after = before.restart({ docs: movedDocs });
    const kept = await after.store.readBlob('m1');

    expect(kept).toEqual({
      uri: `file://${movedDocs}/onsite/media/m1.m4a`,
      size: 3,
      mime: 'audio/mp4',
    });
    const { gateway, seen } = idempotentServer();
    const result = await syncOutbox(after.store, gateway, OWNER, NOW);
    expect(result.sent).toBe(1);
    expect([...seen.media.keys()]).toEqual(['m1']);
    expect((await get(after, 'r1'))?.media[0]?.skipped).toBeUndefined();
  });

  it('a missing file reads as null and the report is sent without it, with the notice', async () => {
    const phone = newPhone();
    await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
    const lost = await capture(phone, 'r1', photo('gone'), 'jpeg');
    await capture(phone, 'r1', photo('kept'), 'jpeg');
    fs.rmSync(pathOf(lost.uri));

    expect(await phone.store.readBlob('gone')).toBeNull();
    const { gateway, seen } = idempotentServer();
    const result = await syncOutbox(phone.store, gateway, OWNER, NOW);

    expect(result.sent).toBe(1);
    expect([...seen.media.keys()]).toEqual(['kept']);
    const stored = await get(phone, 'r1');
    expect(stored?.stage).toBe(SyncStage.DONE);
    expect(skippedNotices(stored ? [stored] : [])).toEqual([
      {
        reportId: 'r1',
        capturedAt: '2026-11-27T12:00:00.000Z',
        reasons: [SkipReason.MISSING],
      },
    ]);
  });

  describe('pruning never removes an entry that is not sent', () => {
    const old = (id: string, stage: SyncStage): OutboxEntry => ({
      ...entry(id, '2026-11-01T12:00:00.000Z', { stage }),
      submission: submission(id, '2026-11-01T12:00:00.000Z', '2026-11-01'),
    });

    it('drops only old sent reports, whatever else is old', async () => {
      const phone = newPhone();
      for (const stage of Object.values(SyncStage)) {
        await phone.store.save(old(`old-${stage}`, stage));
      }
      await phone.store.save(old('theirs', SyncStage.PENDING));

      await pruneOutbox(phone.store, MUCH_LATER);

      const left = (await phone.store.list()).map(item => item.submission.id);
      expect(left.sort()).toEqual(
        Object.values(SyncStage)
          .filter(stage => stage !== SyncStage.DONE)
          .map(stage => `old-${stage}`)
          .concat('theirs')
          .sort(),
      );
    });

    it('the store itself refuses to remove a report that was not sent', async () => {
      // Defence in depth: whatever calls remove, an unsent report has no other copy.
      const phone = newPhone();
      for (const stage of [
        SyncStage.PENDING,
        SyncStage.SAVED,
        SyncStage.REJECTED,
      ]) {
        await phone.store.save(old(`r-${stage}`, stage));
        await phone.store.remove(`r-${stage}`);
        expect((await get(phone, `r-${stage}`))?.stage).toBe(stage);
      }
    });

    it('the store itself refuses to remove a report that was not sent, and keeps its files', async () => {
      // With media: a check that is only in the SQL would still delete the files first.
      const phone = newPhone();
      for (const stage of [
        SyncStage.PENDING,
        SyncStage.SAVED,
        SyncStage.REJECTED,
      ]) {
        const id = `w-${stage}`;
        await phone.store.save(old(id, stage));
        await capture(phone, id, photo(`m-${stage}`), 'jpeg');
        // Marked as uploaded (so a leftover collector would take it) but not sent.
        await phone.store.update(id, item => {
          item.media[0].uploaded = true;
        });
        await phone.store.remove(id);

        expect((await get(phone, id))?.stage).toBe(stage);
        expect(await phone.store.readBlob(`m-${stage}`)).not.toBeNull();
      }
    });

    it('a sent report takes only the files of media it is done with', async () => {
      const phone = newPhone();
      await phone.store.save(old('r1', SyncStage.PENDING));
      await capture(phone, 'r1', photo('done'), 'jpeg');
      await capture(phone, 'r1', photo('waiting'), 'jpeg');
      await phone.store.update('r1', item => {
        item.media[0].uploaded = true;
        item.stage = SyncStage.DONE;
      });

      await pruneOutbox(phone.store, MUCH_LATER);

      expect(await get(phone, 'r1')).toBeUndefined();
      expect(filesOnDisk(phone)).toEqual(['waiting.jpg']);
      expect(
        phone.db.execute('SELECT media_id FROM outbox_files').rows,
      ).toEqual([{ media_id: 'waiting' }]);
    });

    it('a sent report goes with any file a killed run left behind', async () => {
      const phone = newPhone();
      await phone.store.save(old('r1', SyncStage.PENDING));
      await capture(phone, 'r1', photo('m1'), 'jpeg');
      // Uploaded and marked, then killed before its file was removed.
      await phone.store.update('r1', item => {
        item.media[0].uploaded = true;
        item.stage = SyncStage.DONE;
      });
      expect(filesOnDisk(phone)).toEqual(['m1.jpg']);

      await pruneOutbox(phone.store, MUCH_LATER);

      expect(await get(phone, 'r1')).toBeUndefined();
      expect(filesOnDisk(phone)).toEqual([]);
      expect(await phone.store.readBlob('m1')).toBeNull();
    });

    it('killed at any point while pruning, nothing unsent is gone and the next prune finishes', async () => {
      const prepare = async (phone: Phone) => {
        await phone.store.save(old('sent', SyncStage.PENDING));
        await capture(phone, 'sent', photo('m1'), 'jpeg');
        await phone.store.update('sent', item => {
          item.media[0].uploaded = true;
          item.stage = SyncStage.DONE;
        });
        await phone.store.save(old('waiting', SyncStage.SAVED));
        await capture(phone, 'waiting', photo('m2'), 'jpeg');
      };
      const total = await countOps(prepare, phone =>
        pruneOutbox(phone.store, MUCH_LATER),
      );

      for (let killAt = 1; killAt <= total; killAt += 1) {
        const healthy = newPhone();
        await prepare(healthy);
        const dying = dyingAt(killAt);
        const doomed = healthy.restart({ run: dying.run, fs: dying.fs });
        await untilKilled(dying, pruneOutbox(doomed.store, MUCH_LATER));

        const reopened = doomed.restart();
        expect((await get(reopened, 'waiting'))?.stage).toBe(SyncStage.SAVED);
        expect(await reopened.store.readBlob('m2')).not.toBeNull();

        await pruneOutbox(reopened.store, MUCH_LATER);
        expect(await get(reopened, 'sent')).toBeUndefined();
        expect(filesOnDisk(reopened)).toEqual(['m2.jpg']);
      }
    });
  });

  it('a phone killed at any point of a run sends the report whole, once, when it opens again', async () => {
    // Between a step that reached the server and the line that records it, the
    // step is repeated, and the server keeps one copy (ids from the phone).
    const total = await countOps(seedFullReport, phone =>
      syncOutbox(phone.store, idempotentServer().gateway, OWNER, NOW),
    );
    expect(total).toBeGreaterThan(10);

    for (let killAt = 1; killAt <= total; killAt += 1) {
      const healthy = newPhone();
      await seedFullReport(healthy);
      const server = idempotentServer();
      const dying = dyingAt(killAt);
      const doomed = healthy.restart({ run: dying.run, fs: dying.fs });
      await untilKilled(
        dying,
        syncOutbox(doomed.store, server.gateway, OWNER, NOW),
      );

      const reopened = doomed.restart();
      const result = await syncOutbox(
        reopened.store,
        server.gateway,
        OWNER,
        NOW,
      );

      const stored = await get(reopened, 'r1');
      expect([killAt, result.sent, stored?.stage]).toEqual([
        killAt,
        1,
        SyncStage.DONE,
      ]);
      expect(
        stored?.media.map(media => [media.id, media.uploaded, media.skipped]),
      ).toEqual([
        ['m1', true, undefined],
        ['m2', true, undefined],
      ]);
      expect([...server.seen.reports.keys()]).toEqual(['r1']);
      expect([...server.seen.media.keys()].sort()).toEqual(['m1', 'm2']);
      expect([...server.seen.posts.keys()]).toEqual(['r1']);

      await pruneOutbox(reopened.store, MUCH_LATER);
      expect(await reopened.store.list()).toEqual([]);
      expect(filesOnDisk(reopened)).toEqual([]);
    }
  });

  describe('a shared phone: sign-out and someone else signing in', () => {
    it("entries survive a sign-out and another person's sign-in; the new person only sees a count", async () => {
      const phone = newPhone();
      await phone.store.save(entry('ana-1', '2026-11-27T12:00:00.000Z'));
      await capture(phone, 'ana-1', voiceNote('m1'));
      await phone.store.save(entry('ana-2', '2026-11-27T13:00:00.000Z'));

      // Ana signs out (the outbox is not touched: the session knows nothing of it)
      // and Beto signs in on the same phone, after the app was closed.
      const betoPhone = phone.restart();
      const beto = idempotentServer();
      await syncOutbox(betoPhone.as('beto'), beto.gateway, 'beto', NOW);

      expect(beto.seen.reports.size).toBe(0);
      expect(await betoPhone.as('beto').pending()).toEqual([]);
      expect(await betoPhone.unbound.othersWaiting('beto')).toBe(2);
      expect(await betoPhone.unbound.waitingCount()).toBe(2);

      // Ana comes back: hers go out, under her session only.
      const ana = idempotentServer();
      const result = await syncOutbox(betoPhone.store, ana.gateway, OWNER, NOW);
      expect(result.sent).toBe(2);
      expect([...ana.seen.media.keys()]).toEqual(['m1']);
      expect(await betoPhone.unbound.othersWaiting('beto')).toBe(0);
    });

    it("pending lists only the owner's waiting reports, oldest first", async () => {
      const phone = newPhone();
      await phone.store.save(entry('late', '2026-11-27T17:00:00.000Z'));
      await phone.store.save(entry('early', '2026-11-27T12:00:00.000Z'));
      await phone.store.save(
        entry('saved', '2026-11-27T14:00:00.000Z', { stage: SyncStage.SAVED }),
      );
      await phone.store.save(
        entry('sent', '2026-11-27T13:00:00.000Z', { stage: SyncStage.DONE }),
      );
      await phone.store.save(
        entry('refused', '2026-11-27T13:30:00.000Z', {
          stage: SyncStage.REJECTED,
        }),
      );
      await phone
        .as('beto')
        .save(entry('theirs', '2026-11-27T11:00:00.000Z', { ownerId: 'beto' }));

      const pending = await phone.store.pending();

      expect(pending.map(item => item.submission.id)).toEqual([
        'early',
        'saved',
        'late',
      ]);
    });
  });

  it('a damaged row is set aside, never deleted, and the rest of the queue goes out', async () => {
    const phone = newPhone();
    await phone.store.save(entry('good', '2026-11-27T12:00:00.000Z'));
    phone.db.execute(
      'INSERT INTO outbox_entries (report_id, owner_id, stage, captured_at, report_date, entry_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        'bad',
        OWNER,
        SyncStage.PENDING,
        '2026-11-27T11:00:00.000Z',
        '2026-11-27',
        '{roto',
        'x',
      ],
    );
    const { gateway, seen } = idempotentServer();

    const result = await syncOutbox(phone.store, gateway, OWNER, NOW);

    expect(result).toMatchObject({ sent: 1, stoppedBy: null });
    expect([...seen.reports.keys()]).toEqual(['good']);
    expect(
      phone.db.execute(
        'SELECT entry_json FROM outbox_entries WHERE report_id = ?',
        ['bad'],
      ).rows,
    ).toEqual([{ entry_json: '{roto' }]);
    // Nothing writes over it either.
    await expect(
      phone.store.save(entry('bad', '2026-11-27T11:00:00.000Z')),
    ).rejects.toMatchObject({ code: 'UNKNOWN' });
    await pruneOutbox(phone.store, MUCH_LATER);
    expect(
      phone.db.execute(
        'SELECT COUNT(*) AS n FROM outbox_entries WHERE report_id = ?',
        ['bad'],
      ).rows[0]?.n,
    ).toBe(1);
  });

  it('a store failure during a run means "retry later", never "refused"', async () => {
    // Anything the store throws is UNKNOWN to the shared logic: the run stops, the report waits.
    const phone = newPhone();
    await phone.store.save(entry('r1', '2026-11-27T12:00:00.000Z'));
    await capture(phone, 'r1', photo('m1'), 'jpeg');
    const flaky = phone.restart({
      fs: {
        ...nodeFileSystem,
        exists: async () => {
          throw new AppError('UNKNOWN', 'el disco no respondió');
        },
      },
    });
    const { gateway } = idempotentServer();

    const result = await syncOutbox(flaky.store, gateway, OWNER, NOW);

    expect(result.stoppedBy).toBe('UNKNOWN');
    expect((await get(flaky, 'r1'))?.stage).not.toBe(SyncStage.REJECTED);
  });
});
