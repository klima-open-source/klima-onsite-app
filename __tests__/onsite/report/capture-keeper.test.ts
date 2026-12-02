/**
 * @jest-environment node
 *
 * A capture kept in the outbox, over the real store on a real SQLite file and
 * a real disk (`newPhone`). The phone filling up is a statement that fails
 * the way SQLite does when it is full.
 */
import fs from 'fs';
import path from 'path';
import {
  MAX_PHOTOS_PER_REPORT,
  PHOTOS_FULL_LINE,
} from '~/features/reports/media';
import { SyncStage } from '~/features/reports/outbox';
import type { OutboxMedia } from '~/features/reports/outbox';
import { CaptureFailure } from '~/features/reports/report-screen';
import { MediaKind } from '~/features/reports/types';
import { CaptureExtension } from '../../../src/onsite/outbox/files';
import type { SqliteOutboxStore } from '../../../src/onsite/outbox/sqlite-store';
import {
  createCaptureKeeper,
  FULL_BELOW_BYTES,
  KeepStatus,
} from '../../../src/onsite/report/capture-keeper';
import type {
  CaptureContext,
  CaptureFile,
  KeepOutcome,
  PendingCapture,
} from '../../../src/onsite/report/capture-keeper';
import { logger } from '~/core/logger';
import { entry, OWNER } from '../../../test-support/outbox-rules';
import { newPhone, pathOf } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const BETO = 'beto';
const FULL_LINE =
  'No se pudo guardar en el teléfono: no tiene espacio. Libera espacio (fotos o videos viejos) y toca «Reintentar».';
const STORAGE_LINE = 'No se pudo guardar en el teléfono. Toca «Reintentar».';

/** 10:58 in Bogotá. */
const TAP = new Date('2026-12-01T15:58:00.000Z');
/** 11:03 in Bogotá: kept after the morning ended. */
const KEPT_AT = new Date('2026-12-01T16:03:00.000Z');

function context(over: Partial<CaptureContext> = {}): CaptureContext {
  return {
    ownerId: OWNER,
    projectId: 'p1',
    location: null,
    startedAt: TAP,
    ...over,
  };
}

/** A voice note as the recorder leaves it: `<tmp>/<id>.m4a`. */
function voiceNote(phone: Phone, id: string, content = 'aac'): CaptureFile {
  const tmpPath = phone.files.tmpPathFor(id, CaptureExtension.M4A);
  fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
  fs.writeFileSync(tmpPath, content);
  return {
    kind: MediaKind.AUDIO,
    mediaId: id,
    tmpPath,
    mime: 'audio/mp4',
    durationS: 42,
  };
}

/** A photo as the camera screen leaves it: `<tmp>/<id>`. */
function photo(phone: Phone, id: string, content = 'jpeg'): CaptureFile {
  const tmpPath = phone.files.tmpPathFor(id);
  fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
  fs.writeFileSync(tmpPath, content);
  return { kind: MediaKind.PHOTO, mediaId: id, tmpPath, mime: 'image/jpeg' };
}

interface SavedFileCall {
  mediaId: string;
  reportId: string;
  tmpPath: string;
  mime: string;
}

/** The keeper over `phone`, with every `saveFile` it makes recorded. */
function keeper(
  phone: Phone,
  options: { free?: number | null; afterCapture?: () => Promise<void> } = {},
) {
  const saved: SavedFileCall[] = [];
  const told: string[][] = [];
  const store: SqliteOutboxStore = {
    ...phone.unbound,
    forOwner: owner => {
      const view = phone.unbound.forOwner(owner);
      return {
        ...view,
        saveFile: (mediaId, reportId, tmpPath, mime) => {
          saved.push({ mediaId, reportId, tmpPath, mime });
          return view.saveFile(mediaId, reportId, tmpPath, mime);
        },
      };
    },
  };
  const afterCapture = jest.fn(
    options.afterCapture ??
      (async () => {
        // Told only once the file and the entry are both kept.
        told.push(
          (await phone.as(OWNER).list()).flatMap(item =>
            item.media.map(media => media.id),
          ),
        );
      }),
  );
  const keep = createCaptureKeeper({
    open: () => ({ store, files: phone.files }),
    afterCapture,
    freeBytes: async () => (options.free === undefined ? null : options.free),
    now: () => KEPT_AT,
  });
  return { keep, saved, told, afterCapture };
}

function asPending(outcome: KeepOutcome): PendingCapture {
  if (outcome.status !== KeepStatus.PENDING) throw new Error('kept');
  return outcome;
}

/** Makes the next `times` statements matching `pattern` fail as SQLite does when the phone is full. */
function fullAt(pattern: RegExp, times = 1) {
  const state = { armed: true, left: times };
  return {
    state,
    run:
      (
        inner: (
          sql: string,
          params: readonly (string | number | null)[],
        ) => Record<string, unknown>[],
      ) =>
      (sql: string, params: readonly (string | number | null)[]) => {
        if (state.armed && pattern.test(sql)) {
          state.left -= 1;
          state.armed = state.left > 0;
          throw new Error('database or disk is full');
        }
        return inner(sql, params);
      },
  };
}

describe('keeping a capture', () => {
  it('a first capture starts a report: its file first, then the entry, then the outbox is told', async () => {
    const phone = newPhone();
    const { keep, saved, told } = keeper(phone);
    const audio = voiceNote(phone, 'm1');

    const outcome = await keep.keep(audio, context());

    expect(outcome.status).toBe(KeepStatus.KEPT);
    const [report] = await phone.as(OWNER).list();
    expect(report).toMatchObject({
      ownerId: OWNER,
      stage: SyncStage.PENDING,
      capturing: true,
      needsReview: true,
      lastCaptureAt: KEPT_AT.toISOString(),
      media: [
        {
          id: 'm1',
          kind: MediaKind.AUDIO,
          mime: 'audio/mp4',
          uploaded: false,
          location: null,
          durationS: 42,
        },
      ],
    });
    // The file handed to the store is the temporary file exactly as built, with the media's own type.
    expect(saved).toEqual([
      {
        mediaId: 'm1',
        reportId: report.submission.id,
        tmpPath: phone.files.tmpPathFor('m1', CaptureExtension.M4A),
        mime: report.media[0].mime,
      },
    ]);
    expect(fs.existsSync(audio.tmpPath)).toBe(false);
    expect((await phone.as(OWNER).readBlob('m1'))?.size).toBe(3);
    await new Promise(resolve => setImmediate(resolve));
    expect(told).toEqual([['m1']]);
  });

  it('a report started at 10:58 and kept at 11:03 is the morning’s: it takes the time of the tap', async () => {
    const phone = newPhone();
    const { keep } = keeper(phone);

    await keep.keep(voiceNote(phone, 'm1'), context());

    const [report] = await phone.as(OWNER).list();
    expect(report.submission.capturedAt).toBe(TAP.toISOString());
    expect(report.submission.reportDate).toBe('2026-12-01');
    expect(report.submission.projectId).toBe('p1');
  });

  it('the next capture joins the report in progress (one transaction), and the half hour starts over', async () => {
    const phone = newPhone();
    const { keep, told } = keeper(phone);
    await keep.keep(voiceNote(phone, 'm1'), context());

    const second = await keep.keep(photo(phone, 'm2'), context());

    const reports = await phone.as(OWNER).list();
    expect(reports).toHaveLength(1);
    expect(second).toEqual({
      status: KeepStatus.KEPT,
      reportId: reports[0].submission.id,
    });
    expect(reports[0].media.map((item: OutboxMedia) => item.id)).toEqual([
      'm1',
      'm2',
    ]);
    await new Promise(resolve => setImmediate(resolve));
    expect(told).toEqual([['m1'], ['m1', 'm2']]);
  });

  it('a refused report is not added to: the capture starts a new one', async () => {
    const phone = newPhone();
    await phone.store.save(
      entry('r-old', '2026-12-01T15:00:00.000Z', {
        capturing: true,
        lastCaptureAt: '2026-12-01T15:50:00.000Z',
        stage: SyncStage.REJECTED,
      }),
    );
    const { keep } = keeper(phone);

    const outcome = await keep.keep(voiceNote(phone, 'm1'), context());

    expect(outcome.status).toBe(KeepStatus.KEPT);
    expect(outcome.status === KeepStatus.KEPT && outcome.reportId).not.toBe(
      'r-old',
    );
  });

  it('the author is who began the capture: a sign-out (or someone else signing in) before it is kept changes nothing', async () => {
    const phone = newPhone();
    // The keeper never asks who is signed in now: the context was fixed at the tap.
    const { keep } = keeper(phone);

    await keep.keep(voiceNote(phone, 'm1'), context({ ownerId: OWNER }));

    expect(await phone.as(BETO).list()).toEqual([]);
    expect((await phone.as(OWNER).list())[0].ownerId).toBe(OWNER);
    expect(await phone.unbound.othersWaiting(BETO)).toBe(1);
  });

  it('a place the phone knew goes with the capture and the report it starts', async () => {
    const phone = newPhone();
    const { keep } = keeper(phone);
    const place = { latitude: 9.24, longitude: -74.75, accuracyM: 12 };

    await keep.keep(voiceNote(phone, 'm1'), context({ location: place }));

    const [report] = await phone.as(OWNER).list();
    expect(report.media[0].location).toEqual(place);
    expect(report.submission.location).toEqual(place);
  });

  it('a place the server would refuse is dropped, never sinking the report', async () => {
    const phone = newPhone();
    const { keep } = keeper(phone);

    await keep.keep(
      voiceNote(phone, 'm1'),
      context({ location: { latitude: 999, longitude: 0, accuracyM: 5 } }),
    );

    const [report] = await phone.as(OWNER).list();
    expect(report.media[0].location).toBeNull();
    expect(report.submission.location).toBeNull();
  });
});

describe('a capture the phone could not keep stays on screen with «Reintentar»', () => {
  it('the phone full while the file is kept: pending with the web’s words; retry with the same id and path keeps it', async () => {
    const full = fullAt(/INSERT INTO outbox_files/);
    const phone = newPhone({ run: full.run });
    const { keep, saved, afterCapture } = keeper(phone, { free: 1_000 });
    const audio = voiceNote(phone, 'm1', 'lo que dije');

    const first = asPending(await keep.keep(audio, context()));

    expect(first.failure).toBe(CaptureFailure.STORAGE_FULL);
    expect(first.message).toBe(FULL_LINE);
    expect(afterCapture).not.toHaveBeenCalled();
    // Nothing points at it, and the recording is back where it was.
    expect(await phone.as(OWNER).list()).toEqual([]);
    expect(fs.readFileSync(audio.tmpPath, 'utf8')).toBe('lo que dije');

    const second = await first.retry();

    expect(second.status).toBe(KeepStatus.KEPT);
    expect(saved).toHaveLength(2);
    // The same media id, temporary file and type; the report is found again
    // (nothing was kept for the first one), as the web's «Reintentar» does.
    const same = ({ mediaId, tmpPath, mime }: SavedFileCall) => ({
      mediaId,
      tmpPath,
      mime,
    });
    expect(same(saved[1])).toEqual(same(saved[0]));
    expect(saved[1].tmpPath).toBe(
      phone.files.tmpPathFor('m1', CaptureExtension.M4A),
    );
    const reports = await phone.as(OWNER).list();
    expect(reports).toHaveLength(1);
    expect(reports[0].submission.id).toBe(saved[1].reportId);
    expect(reports[0].submission.capturedAt).toBe(TAP.toISOString());
    expect(afterCapture).toHaveBeenCalledTimes(1);
  });

  it('a retry whose file was never kept joins the report in progress now, never starting a second one', async () => {
    const full = fullAt(/INSERT INTO outbox_files/);
    const phone = newPhone({ run: full.run });
    const { keep } = keeper(phone);
    const first = asPending(await keep.keep(voiceNote(phone, 'm1'), context()));
    // Meanwhile a photo started the report.
    const photoKept = await keep.keep(photo(phone, 'p1'), context());

    const retried = await first.retry();

    const reports = await phone.as(OWNER).list();
    expect(reports).toHaveLength(1);
    expect(retried).toEqual(photoKept);
    expect(reports[0].media.map((item: OutboxMedia) => item.id)).toEqual([
      'p1',
      'm1',
    ]);
  });

  it('the file kept but not its entry: the retry writes the entry only, the file stays the one kept', async () => {
    const full = fullAt(/INSERT INTO outbox_entries/);
    const phone = newPhone({ run: full.run });
    const { keep, saved } = keeper(phone);
    const audio = voiceNote(phone, 'm1', 'lo que dije');

    const first = asPending(await keep.keep(audio, context()));
    expect(first.failure).toBe(CaptureFailure.STORAGE_FULL);
    const stored = await phone.as(OWNER).readBlob('m1');
    expect(stored).not.toBeNull();

    expect((await first.retry()).status).toBe(KeepStatus.KEPT);
    expect(saved).toHaveLength(1);
    expect(fs.readFileSync(pathOf(stored?.uri ?? ''), 'utf8')).toBe(
      'lo que dije',
    );
    expect((await phone.as(OWNER).list())[0].media[0].id).toBe('m1');
  });

  it('a failure that is not about space says so, in the web’s other words', async () => {
    const phone = newPhone();
    let fails = true;
    const broken = createCaptureKeeper({
      open: () => {
        if (fails) throw new Error('unable to open database file');
        return { store: phone.unbound, files: phone.files };
      },
      afterCapture: async () => undefined,
      freeBytes: async () => FULL_BELOW_BYTES * 10,
    });

    const first = asPending(
      await broken.keep(voiceNote(phone, 'm1'), context()),
    );

    expect(first.failure).toBe(CaptureFailure.STORAGE);
    expect(first.message).toBe(STORAGE_LINE);
    fails = false;
    expect((await first.retry()).status).toBe(KeepStatus.KEPT);
  });

  it('two taps on «Reintentar» make one try', async () => {
    const full = fullAt(/INSERT INTO outbox_files/);
    const phone = newPhone({ run: full.run });
    const { keep, saved } = keeper(phone);
    const first = asPending(await keep.keep(voiceNote(phone, 'm1'), context()));

    const [a, b] = await Promise.all([first.retry(), first.retry()]);

    expect(a).toBe(b);
    expect(saved).toHaveLength(2);
    expect(await phone.as(OWNER).list()).toHaveLength(1);
  });

  it('«Descartar» deletes the recording; one kept without its entry goes with its row', async () => {
    const phone = newPhone({ run: fullAt(/INSERT INTO outbox_files/).run });
    const { keep } = keeper(phone);
    const audio = voiceNote(phone, 'm1');
    const first = asPending(await keep.keep(audio, context()));
    await first.discard();
    expect(fs.existsSync(audio.tmpPath)).toBe(false);

    const other = newPhone({ run: fullAt(/INSERT INTO outbox_entries/).run });
    const second = asPending(
      await keeper(other).keep.keep(voiceNote(other, 'm2'), context()),
    );
    await second.discard();
    expect(await other.as(OWNER).readBlob('m2')).toBeNull();
    expect(other.db.execute('SELECT media_id FROM outbox_files').rows).toEqual(
      [],
    );
  });

  it('a report gone from under a capture is made again around it: no file is left pointing nowhere', async () => {
    const phone = newPhone();
    const { keep } = keeper(phone);
    const first = await keep.keep(voiceNote(phone, 'm1'), context());
    const reportId = first.status === KeepStatus.KEPT ? first.reportId : '';
    // Gone between the read and the change (only a bug could do it).
    const store: SqliteOutboxStore = {
      ...phone.unbound,
      forOwner: owner => {
        const view = phone.unbound.forOwner(owner);
        return {
          ...view,
          update: (id, change) => {
            phone.db.execute('DELETE FROM outbox_entries WHERE report_id = ?', [
              id,
            ]);
            return view.update(id, change);
          },
        };
      },
    };
    const vanishing = createCaptureKeeper({
      open: () => ({ store, files: phone.files }),
      afterCapture: async () => undefined,
      freeBytes: async () => null,
      now: () => KEPT_AT,
    });

    expect((await vanishing.keep(photo(phone, 'm2'), context())).status).toBe(
      KeepStatus.KEPT,
    );

    const reports = await phone.as(OWNER).list();
    expect(reports).toHaveLength(1);
    expect(reports[0].submission.id).toBe(reportId);
    expect(reports[0].media.map((item: OutboxMedia) => item.id)).toEqual([
      'm2',
    ]);
  });
});

describe('what the rules refuse', () => {
  it('the 13th photo is refused with PHOTOS_FULL_LINE, and nothing is stored or deleted', async () => {
    const phone = newPhone();
    const { keep, saved } = keeper(phone);
    for (let n = 1; n <= MAX_PHOTOS_PER_REPORT; n += 1) {
      expect((await keep.keep(photo(phone, `p${n}`), context())).status).toBe(
        KeepStatus.KEPT,
      );
    }
    const extra = photo(phone, 'p13');

    const refused = asPending(await keep.keep(extra, context()));

    expect(refused.failure).toBe(CaptureFailure.REFUSED);
    expect(refused.message).toBe(PHOTOS_FULL_LINE);
    expect(saved).toHaveLength(MAX_PHOTOS_PER_REPORT);
    expect(fs.existsSync(extra.tmpPath)).toBe(true);
  });

  it('an empty file is refused with the web’s words', async () => {
    const phone = newPhone();
    const { keep } = keeper(phone);

    const refused = asPending(
      await keep.keep(photo(phone, 'p1', ''), context()),
    );

    expect(refused.failure).toBe(CaptureFailure.REFUSED);
    expect(refused.message).toBe('La foto salió vacía. Toma otra.');
    expect(await phone.as(OWNER).list()).toEqual([]);
  });
});

describe('the outbox is told, never waited for', () => {
  it('keep answers KEPT once the file and the entry are kept, while the send it asked for is still going', async () => {
    const phone = newPhone();
    // A send that takes minutes: a 180 s note uploading on a weak signal.
    const { keep, afterCapture } = keeper(phone, {
      afterCapture: () => new Promise<void>(() => undefined),
    });

    const outcome = await keep.keep(voiceNote(phone, 'm1'), context());

    expect(outcome.status).toBe(KeepStatus.KEPT);
    expect(afterCapture).toHaveBeenCalledTimes(1);
    expect((await phone.as(OWNER).list())[0].media[0].id).toBe('m1');
  });

  it('a send that fails after the capture was kept goes to the log, never back to the screen', async () => {
    const phone = newPhone();
    const { keep } = keeper(phone, {
      afterCapture: async () => {
        throw new Error('the outbox could not run');
      },
    });

    expect((await keep.keep(voiceNote(phone, 'm1'), context())).status).toBe(
      KeepStatus.KEPT,
    );
    await new Promise(resolve => setImmediate(resolve));
    expect(jest.mocked(logger.error)).toHaveBeenCalledWith(
      'capture',
      expect.objectContaining({ message: 'the outbox could not run' }),
    );
  });
});

describe('a capture is kept once, and what is kept is never deleted', () => {
  it('keeping the same capture twice keeps it once: one file, one media in the report', async () => {
    const phone = newPhone();
    const { keep, saved } = keeper(phone);
    const audio = voiceNote(phone, 'm1');

    const one = await keep.keep(audio, context());
    const two = await keep.keep(audio, context());

    expect(two).toEqual(one);
    expect(saved).toHaveLength(1);
    const [report] = await phone.as(OWNER).list();
    expect(report.media.map((item: OutboxMedia) => item.id)).toEqual(['m1']);
  });

  it('two keeps of the same capture at once (a report in progress) still list it once', async () => {
    const phone = newPhone();
    await phone.store.save(
      entry('r1', TAP.toISOString(), {
        capturing: true,
        lastCaptureAt: TAP.toISOString(),
      }),
    );
    const { keep } = keeper(phone);
    const audio = voiceNote(phone, 'm1');

    const [a, b] = await Promise.all([
      keep.keep(audio, context()),
      keep.keep(audio, context()),
    ]);

    expect([a.status, b.status]).toEqual([KeepStatus.KEPT, KeepStatus.KEPT]);
    const [report] = await phone.as(OWNER).list();
    expect(report.media.map((item: OutboxMedia) => item.id)).toEqual(['m1']);
  });

  it('two keepers keeping the same capture at once never move its file twice: it stays readable for its report', async () => {
    const phone = newPhone();
    const audio = voiceNote(phone, 'm1', 'lo que dije');

    const [a, b] = await Promise.all([
      keeper(phone).keep.keep(audio, context()),
      keeper(phone).keep.keep(audio, context()),
    ]);

    expect(b).toEqual(a);
    const reports = await phone.as(OWNER).list();
    expect(reports).toHaveLength(1);
    expect(reports[0].media.map((item: OutboxMedia) => item.id)).toEqual([
      'm1',
    ]);
    const blob = await phone.as(OWNER).readBlob('m1');
    expect(fs.readFileSync(pathOf(blob?.uri ?? ''), 'utf8')).toBe(
      'lo que dije',
    );
  });

  it('a pending capture kept by its retry is inert: a later «Reintentar» answers KEPT, a later «Descartar» deletes nothing', async () => {
    const phone = newPhone({ run: fullAt(/INSERT INTO outbox_entries/).run });
    const { keep } = keeper(phone);
    const first = asPending(await keep.keep(voiceNote(phone, 'm1'), context()));
    const ok = await first.retry();

    const again = await first.retry();
    await first.discard();

    expect(ok.status).toBe(KeepStatus.KEPT);
    expect(again).toEqual(ok);
    const [report] = await phone.as(OWNER).list();
    expect(report.media.map((item: OutboxMedia) => item.id)).toEqual(['m1']);
    expect(await phone.as(OWNER).readBlob('m1')).not.toBeNull();
  });

  it('«Descartar» never deletes a file a stored report points at, whoever kept it', async () => {
    const phone = newPhone({ run: fullAt(/UPDATE outbox_entries/, 2).run });
    const { keep } = keeper(phone);
    await phone.store.save(
      entry('r1', TAP.toISOString(), {
        capturing: true,
        lastCaptureAt: TAP.toISOString(),
      }),
    );
    const audio = voiceNote(phone, 'm1');
    // The screen kept the same capture twice (it should have retried); both
    // stored the file for r1 and failed to write the entry.
    const first = asPending(await keep.keep(audio, context()));
    const stale = asPending(await keep.keep(audio, context()));
    expect((await first.retry()).status).toBe(KeepStatus.KEPT);

    await stale.discard();

    expect(await phone.as(OWNER).readBlob('m1')).not.toBeNull();
    expect((await phone.as(OWNER).list())[0].media[0].id).toBe('m1');
  });

  it('a discarded capture is inert too: a later «Reintentar» does nothing', async () => {
    const phone = newPhone({ run: fullAt(/INSERT INTO outbox_files/).run });
    const { keep, saved } = keeper(phone);
    const first = asPending(await keep.keep(voiceNote(phone, 'm1'), context()));
    await first.discard();

    const after = await first.retry();

    expect(after.status).toBe(KeepStatus.PENDING);
    expect(saved).toHaveLength(1);
    expect(await phone.as(OWNER).list()).toEqual([]);
  });
});
