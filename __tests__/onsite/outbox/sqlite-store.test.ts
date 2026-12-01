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
import type { FileSystem } from '../../../src/onsite/outbox/files';
import type { RunStatement } from '../../../src/onsite/outbox/sql';
import type { NativeFile } from '../../../src/onsite/outbox/sqlite-store';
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
    phone.tmpFile(media.id, content),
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
    if (!(err instanceof Killed)) throw err;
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
        phone.store.saveFile('m1', 'r1', phone.tmpFile('m1', 'x'), 'audio/mp4'),
      ).rejects.toThrow('sin espacio');

      expect(await phone.store.readBlob('m1')).toBeNull();
    });

    it('a file of zero bytes is neither recorded nor left on disk', async () => {
      const phone = newPhone();

      await expect(
        phone.store.saveFile('m1', 'r1', phone.tmpFile('m1', ''), 'audio/mp4'),
      ).rejects.toMatchObject({ code: 'UNKNOWN' });

      expect(await phone.store.readBlob('m1')).toBeNull();
      expect(filesOnDisk(phone)).toEqual([]);
    });

    it('saving the same capture again keeps one file and gives the same one back', async () => {
      const phone = newPhone();
      const first = await phone.store.saveFile(
        'm1',
        'r1',
        phone.tmpFile('m1', 'abc'),
        'audio/mp4',
      );

      const again = await phone.store.saveFile(
        'm1',
        'r1',
        phone.tmpFile('m1-otra', 'abcdef'),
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
          phone.tmpFile('x', 'a'),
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
      await syncOutbox(betoPhone.store, beto.gateway, 'beto', NOW);

      expect(beto.seen.reports.size).toBe(0);
      expect(await betoPhone.store.pending('beto')).toEqual([]);
      expect(await betoPhone.store.othersWaiting('beto')).toBe(2);
      expect(await betoPhone.store.othersWaiting(null)).toBe(2);

      // Ana comes back: hers go out, under her session only.
      const ana = idempotentServer();
      const result = await syncOutbox(betoPhone.store, ana.gateway, OWNER, NOW);
      expect(result.sent).toBe(2);
      expect([...ana.seen.media.keys()]).toEqual(['m1']);
      expect(await betoPhone.store.othersWaiting('beto')).toBe(0);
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
      await phone.store.save(
        entry('theirs', '2026-11-27T11:00:00.000Z', { ownerId: 'beto' }),
      );

      const pending = await phone.store.pending(OWNER);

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
