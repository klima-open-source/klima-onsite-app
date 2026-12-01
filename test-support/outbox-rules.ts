/**
 * The rules of `web/app/features/reports/outbox.test.ts`, run against any
 * outbox store: the promise the app makes to someone standing in a field with
 * no signal — what you saved will arrive, once, in order — must hold whatever
 * keeps the entries. Each case keeps its name and its assertions from the web
 * suite; only how the store is built and read changes (`OutboxHarness`).
 *
 * Not ported: the pure helpers that touch no store (`skippedNotices`,
 * `noteCapture`, `fileStorageOf`), which the web suite covers once, and the
 * browser gateway's time limits (the native gateway's are T2.4).
 */
import { AppError } from '~/core/errors';
import { ChecklistItem } from '~/features/reports/checklist';
import type {
  OutboxEntry,
  OutboxMedia,
  OutboxStore,
  ReportsGateway,
  StoredFile,
} from '~/features/reports/outbox';
import {
  pruneOutbox,
  retryEntry,
  SkipReason,
  skippedNotices,
  SyncStage,
  syncOutbox,
} from '~/features/reports/outbox';
import type { ReviewOutcome } from '~/features/reports/review';
import { ReviewStatus } from '~/features/reports/review';
import type { ReportSubmission } from '~/features/reports/schemas';
import { MediaKind } from '~/features/reports/types';

/** One store under test, with what the rules need to look at it. */
export interface OutboxHarness {
  store: OutboxStore<StoredFile>;
  /** The entry as it is kept right now. */
  get(reportId: string): Promise<OutboxEntry | undefined>;
  /** Whether the phone still holds the file. */
  hasFile(mediaId: string): Promise<boolean>;
  /** What the phone does when the resident records once more: the file first, then the entry. */
  captureAgain(reportId: string, media: OutboxMedia, now: Date): Promise<void>;
}

/** A store holding `entries`, with a file for each id in `files` (its content). */
export type MakeHarness = (
  entries: OutboxEntry[],
  files?: Record<string, string>,
) => Promise<OutboxHarness>;

export const OWNER = 'ana';

export function submission(
  id: string,
  capturedAt: string,
  reportDate = '2026-11-27',
): ReportSubmission {
  return {
    id,
    projectId: 'p1',
    reportDate,
    capturedAt,
    weather: null,
    safetyTopic: null,
    onTrack: true,
    varianceReason: null,
    notes: null,
    tomorrowPlan: [],
    location: null,
    crew: [],
    activities: [],
    newBlockers: [],
    closedBlockerIds: [],
  };
}

export function entry(
  id: string,
  capturedAt: string,
  overrides: Partial<OutboxEntry> = {},
): OutboxEntry {
  return {
    ownerId: OWNER,
    submission: submission(id, capturedAt),
    media: [],
    stage: SyncStage.PENDING,
    lastError: null,
    ...overrides,
  };
}

export const REVIEWED_OUTCOME: ReviewOutcome = {
  status: ReviewStatus.REVIEWED,
  covered: [ChecklistItem.ATTENDANCE],
  missing: [ChecklistItem.OVERTIME],
  prompt: null,
  inaudible: false,
  unusablePhotoIds: [],
  summary: [],
  plan: [],
  tomorrowPlan: [],
};

export function gateway(
  overrides: Partial<ReportsGateway<StoredFile>> = {},
): ReportsGateway<StoredFile> & {
  submit: jest.Mock;
  uploadMedia: jest.Mock;
  review: jest.Mock;
  publish: jest.Mock;
} {
  return {
    submit: jest.fn(overrides.submit ?? (async () => {})),
    uploadMedia: jest.fn(overrides.uploadMedia ?? (async () => {})),
    review: jest.fn(overrides.review ?? (async () => REVIEWED_OUTCOME)),
    publish: jest.fn(overrides.publish ?? (async () => {})),
  };
}

const NOW = new Date('2026-11-27T21:00:00.000Z');

function minutesBeforeNow(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

/** Typed instead of said: enough for the report to be reviewed. */
const SAID = 'Hoy éramos 4 de Solé.';

function voiceNote(id: string, uploaded = false): OutboxMedia {
  return { id, kind: MediaKind.AUDIO, mime: 'audio/mp4', uploaded };
}

function photo(id: string, uploaded = false, mime = 'image/jpeg'): OutboxMedia {
  return { id, kind: MediaKind.PHOTO, mime, uploaded };
}

function recording(
  id: string,
  minutesAgo: number,
  overrides: Partial<OutboxEntry> = {},
): OutboxEntry {
  return entry(id, minutesBeforeNow(minutesAgo), {
    capturing: true,
    lastCaptureAt: minutesBeforeNow(minutesAgo),
    residentText: null,
    needsReview: true,
    review: null,
    ...overrides,
  });
}

const CLEAN = {
  sent: 1,
  rejected: 0,
  blocked: 0,
  unpublished: 0,
  held: 0,
  stoppedBy: null,
};

/** Registers the rules as a `describe` block for one store. */
export function describeOutboxRules(name: string, make: MakeHarness): void {
  describe(`${name}: syncOutbox`, () => {
    it('saves the report, uploads its files, then posts it — in that order', async () => {
      const calls: string[] = [];
      const h = await make(
        [entry('r1', '2026-11-27T12:00:00.000Z', { media: [photo('m1')] })],
        { m1: 'x' },
      );

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async () => {
            calls.push('submit');
          },
          uploadMedia: async (_id, media) => {
            calls.push(`upload:${media.id}`);
          },
          review: async () => {
            calls.push('review');
            return REVIEWED_OUTCOME;
          },
          publish: async () => {
            calls.push('publish');
          },
        }),
        OWNER,
      );

      expect(calls).toEqual(['submit', 'upload:m1', 'publish']);
      expect(result).toEqual(CLEAN);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.DONE);
      expect(await h.hasFile('m1')).toBe(false);
    });

    it('sends the oldest report first so the thread reads in order', async () => {
      const order: string[] = [];
      const h = await make([
        entry('late', '2026-11-27T21:30:00.000Z'),
        entry('early', '2026-11-27T12:00:00.000Z'),
      ]);

      await syncOutbox(
        h.store,
        gateway({
          submit: async item => {
            order.push(item.id);
          },
        }),
        OWNER,
      );

      expect(order).toEqual(['early', 'late']);
    });

    it('keeps everything queued when the connection drops, and stops trying', async () => {
      const h = await make([
        entry('r1', '2026-11-27T12:00:00.000Z'),
        entry('r2', '2026-11-27T17:00:00.000Z'),
      ]);
      const sender = gateway({
        submit: async () => {
          throw new AppError('NETWORK');
        },
      });

      const result = await syncOutbox(h.store, sender, OWNER);

      expect(result).toEqual({ ...CLEAN, sent: 0, stoppedBy: 'NETWORK' });
      expect(sender.submit).toHaveBeenCalledTimes(1);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.PENDING);
      expect((await h.get('r2'))?.stage).toBe(SyncStage.PENDING);
    });

    it('resumes at the step that failed instead of sending the report again', async () => {
      const h = await make(
        [
          entry('r1', '2026-11-27T12:00:00.000Z', {
            media: [photo('m1'), photo('m2')],
          }),
        ],
        { m1: '1', m2: '2' },
      );

      const firstUploads: string[] = [];
      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async (_id, media) => {
            if (media.id === 'm2') throw new AppError('NETWORK');
            firstUploads.push(media.id);
          },
        }),
        OWNER,
      );
      expect((await h.get('r1'))?.stage).toBe(SyncStage.SAVED);
      expect(firstUploads).toEqual(['m1']);

      const secondUploads: string[] = [];
      const second = gateway({
        uploadMedia: async (_id, media) => {
          secondUploads.push(media.id);
        },
      });
      const result = await syncOutbox(h.store, second, OWNER);

      expect(second.submit).not.toHaveBeenCalled();
      expect(secondUploads).toEqual(['m2']);
      expect(result.sent).toBe(1);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.DONE);
    });

    it('waits for a new sign-in instead of discarding reports when the session expired', async () => {
      const h = await make([entry('r1', '2026-11-27T12:00:00.000Z')]);

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async () => {
            throw new AppError('UNAUTHORIZED');
          },
        }),
        OWNER,
      );

      expect(result.stoppedBy).toBe('UNAUTHORIZED');
      expect((await h.get('r1'))?.stage).toBe(SyncStage.PENDING);
    });

    it('an unknown failure keeps the report queued, never refused', async () => {
      // Native rule (plan, T1.5 notes): UNAUTHORIZED and UNKNOWN mean "retry later".
      const h = await make([entry('r1', '2026-11-27T12:00:00.000Z')]);

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async () => {
            throw new Error('algo raro del teléfono');
          },
        }),
        OWNER,
      );

      expect(result.stoppedBy).toBe('UNKNOWN');
      expect((await h.get('r1'))?.stage).toBe(SyncStage.PENDING);
    });

    it('sets a refused report aside and keeps sending the rest', async () => {
      const h = await make([
        entry('bad', '2026-11-27T12:00:00.000Z'),
        entry('good', '2026-11-27T17:00:00.000Z'),
      ]);

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async item => {
            if (item.id === 'bad') {
              throw new AppError('BAD_REQUEST', 'El reporte no es válido.');
            }
          },
        }),
        OWNER,
      );

      expect(result).toEqual({ ...CLEAN, rejected: 1 });
      expect(await h.get('bad')).toMatchObject({
        stage: SyncStage.REJECTED,
        lastError: 'El reporte no es válido.',
      });
      expect((await h.get('good'))?.stage).toBe(SyncStage.DONE);
    });

    it('a refused access keeps the report queued and lets the rest through', async () => {
      const h = await make([
        entry('blocked', '2026-11-27T12:00:00.000Z'),
        entry('good', '2026-11-27T17:00:00.000Z'),
      ]);

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async item => {
            if (item.id === 'blocked') {
              throw new AppError('FORBIDDEN', 'No tienes acceso.');
            }
          },
        }),
        OWNER,
      );

      expect(result).toEqual({ ...CLEAN, blocked: 1 });
      expect(await h.get('blocked')).toMatchObject({
        stage: SyncStage.PENDING,
        accessRefused: true,
        lastError: 'No tienes acceso.',
      });
      expect((await h.get('good'))?.stage).toBe(SyncStage.DONE);
    });

    it('a file refused after the report was saved rejects it and keeps the file', async () => {
      const h = await make(
        [
          entry('r1', '2026-11-27T12:00:00.000Z', {
            stage: SyncStage.SAVED,
            media: [photo('m1')],
          }),
        ],
        { m1: 'x' },
      );

      const result = await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async () => {
            throw new AppError('FORBIDDEN', 'Ya pasó el plazo.');
          },
        }),
        OWNER,
      );

      expect(result).toMatchObject({ rejected: 1, blocked: 0 });
      const stored = await h.get('r1');
      expect(stored).toMatchObject({
        stage: SyncStage.REJECTED,
        lastError: 'Ya pasó el plazo.',
      });
      expect(stored?.accessRefused).toBeUndefined();
      expect(stored?.media[0]).toMatchObject({ uploaded: false });
      expect(await h.hasFile('m1')).toBe(true);
    });

    it('a review refused after the report was saved rejects it', async () => {
      const h = await make([
        recording('r1', 60, { stage: SyncStage.SAVED, residentText: SAID }),
      ]);

      const result = await syncOutbox(
        h.store,
        gateway({
          review: async () => {
            throw new AppError('FORBIDDEN', 'Ya pasó el plazo.');
          },
        }),
        OWNER,
        NOW,
      );

      expect(result).toMatchObject({ rejected: 1, blocked: 0 });
      expect((await h.get('r1'))?.stage).toBe(SyncStage.REJECTED);
    });

    it('retrying after a partial upload sends only the files not yet uploaded', async () => {
      const h = await make(
        [
          entry('r1', '2026-11-27T12:00:00.000Z', {
            stage: SyncStage.SAVED,
            media: [photo('done', true), photo('left')],
          }),
        ],
        { left: 'x' },
      );
      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async () => {
            throw new AppError('FORBIDDEN', 'Ya pasó el plazo.');
          },
        }),
        OWNER,
      );
      await h.store.update('r1', retryEntry);

      const uploaded: string[] = [];
      const result = await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async (_id, media) => {
            uploaded.push(media.id);
          },
        }),
        OWNER,
      );

      expect(uploaded).toEqual(['left']);
      expect(result.sent).toBe(1);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.DONE);
    });

    it('access granted later clears the mark', async () => {
      const h = await make([entry('r1', '2026-11-27T12:00:00.000Z')]);

      await syncOutbox(
        h.store,
        gateway({
          submit: async () => {
            throw new AppError('FORBIDDEN', 'No tienes acceso.');
          },
        }),
        OWNER,
      );
      expect((await h.get('r1'))?.accessRefused).toBe(true);

      const result = await syncOutbox(h.store, gateway(), OWNER);

      expect(result.sent).toBe(1);
      expect(await h.get('r1')).toMatchObject({
        accessRefused: false,
        stage: SyncStage.DONE,
      });
    });

    it('still delivers the report when the phone lost one of its photos, and says so', async () => {
      // `gone` has no content: the harness stores it, then loses it, as a phone would.
      const h = await make([
        entry('r1', '2026-11-27T12:00:00.000Z', { media: [photo('gone')] }),
      ]);
      const sender = gateway();

      const result = await syncOutbox(h.store, sender, OWNER);

      expect(sender.uploadMedia).not.toHaveBeenCalled();
      expect(result.sent).toBe(1);
      const stored = await h.get('r1');
      expect(stored?.stage).toBe(SyncStage.DONE);
      expect(stored?.media[0]).toMatchObject({
        uploaded: true,
        skipped: SkipReason.MISSING,
      });
      expect(skippedNotices(stored ? [stored] : [])).toEqual([
        {
          reportId: 'r1',
          capturedAt: '2026-11-27T12:00:00.000Z',
          reasons: [SkipReason.MISSING],
        },
      ]);
    });

    it('skips a file the server refuses and still delivers the report', async () => {
      const h = await make(
        [
          entry('r1', '2026-11-27T12:00:00.000Z', {
            media: [photo('huge'), photo('fine')],
          }),
        ],
        { huge: 'x', fine: 'y' },
      );
      const uploaded: string[] = [];

      const result = await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async (_reportId, media) => {
            if (media.id === 'huge') {
              throw new AppError('BAD_REQUEST', 'La foto pesa demasiado.');
            }
            uploaded.push(media.id);
          },
        }),
        OWNER,
      );

      expect(result).toEqual(CLEAN);
      expect(uploaded).toEqual(['fine']);
      const stored = await h.get('r1');
      expect(stored?.stage).toBe(SyncStage.DONE);
      expect(stored?.media.find(item => item.id === 'huge')).toMatchObject({
        uploaded: true,
        skipped: SkipReason.REFUSED,
      });
      expect(await h.hasFile('huge')).toBe(false);
    });

    it('still stops when an upload fails because of the connection', async () => {
      const h = await make(
        [entry('r1', '2026-11-27T12:00:00.000Z', { media: [photo('p')] })],
        { p: 'x' },
      );

      const result = await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async () => {
            throw new AppError('NETWORK', 'Sin conexión.');
          },
        }),
        OWNER,
      );

      expect(result.stoppedBy).toBe('NETWORK');
      expect((await h.get('r1'))?.media[0]?.uploaded).toBe(false);
    });

    it('does not touch reports that were already sent', async () => {
      const h = await make([
        entry('r1', '2026-11-27T12:00:00.000Z', { stage: SyncStage.DONE }),
      ]);
      const sender = gateway();

      await syncOutbox(h.store, sender, OWNER);

      expect(sender.submit).not.toHaveBeenCalled();
      expect(sender.publish).not.toHaveBeenCalled();
    });
  });

  describe(`${name}: syncOutbox with files the server refuses`, () => {
    const twoPhotos = () =>
      make(
        [
          entry('r1', '2026-11-27T12:00:00.000Z', {
            media: [photo('a'), photo('b', false, 'image/heic')],
          }),
        ],
        { a: 'x', b: 'y' },
      );

    it('remembers every skipped file with its cause, whatever fails afterwards', async () => {
      const h = await twoPhotos();

      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async (_id, media) => {
            if (media.id === 'a') {
              throw new AppError('BAD_REQUEST', 'Grande.', {
                context: { method: 'POST', url: '/media', httpStatus: 413 },
              });
            }
            throw new AppError('BAD_REQUEST', 'Tipo.', {
              context: { method: 'POST', url: '/media', httpStatus: 415 },
            });
          },
          review: async () => {
            throw new AppError('BAD_REQUEST', 'La revisión falló.');
          },
        }),
        OWNER,
      );

      const media = (await h.get('r1'))?.media;
      expect(media?.find(item => item.id === 'a')?.skipped).toBe(
        SkipReason.TOO_LARGE,
      );
      expect(media?.find(item => item.id === 'b')?.skipped).toBe(
        SkipReason.UNSUPPORTED,
      );
    });

    it('does not use lastError for a skipped file', async () => {
      const h = await twoPhotos();

      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async () => {
            throw new AppError('BAD_REQUEST', 'No.');
          },
        }),
        OWNER,
      );

      expect((await h.get('r1'))?.lastError).toBeNull();
      expect((await h.get('r1'))?.stage).toBe(SyncStage.DONE);
    });
  });

  describe(`${name}: syncOutbox on a shared phone`, () => {
    it("never sends someone else's reports, and never marks them refused", async () => {
      const h = await make([
        entry('mine', '2026-11-27T12:00:00.000Z'),
        entry('theirs', '2026-11-27T13:00:00.000Z', { ownerId: 'beto' }),
      ]);
      const sent: string[] = [];

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async item => {
            sent.push(item.id);
          },
        }),
        OWNER,
      );

      expect(sent).toEqual(['mine']);
      expect(result.sent).toBe(1);
      expect((await h.get('theirs'))?.stage).toBe(SyncStage.PENDING);
    });
  });

  describe(`${name}: syncOutbox when Discord fails`, () => {
    it('keeps the report saved and moves on to the next one', async () => {
      const h = await make([
        entry('refused', '2026-11-27T12:00:00.000Z'),
        entry('next', '2026-11-27T17:00:00.000Z'),
      ]);

      const result = await syncOutbox(
        h.store,
        gateway({
          publish: async id => {
            if (id === 'refused') {
              throw new AppError('SERVER_ERROR', 'Discord no respondió.');
            }
          },
        }),
        OWNER,
      );

      expect(result).toEqual({ ...CLEAN, unpublished: 1 });
      expect(await h.get('refused')).toMatchObject({
        stage: SyncStage.SAVED,
        lastError: 'Discord no respondió.',
      });
      expect((await h.get('next'))?.stage).toBe(SyncStage.DONE);
    });

    it('stops when the connection is what failed', async () => {
      const h = await make([
        entry('r1', '2026-11-27T12:00:00.000Z'),
        entry('r2', '2026-11-27T17:00:00.000Z'),
      ]);

      const result = await syncOutbox(
        h.store,
        gateway({
          publish: async () => {
            throw new AppError('NETWORK');
          },
        }),
        OWNER,
      );

      expect(result.stoppedBy).toBe('NETWORK');
      expect((await h.get('r2'))?.stage).toBe(SyncStage.PENDING);
    });
  });

  describe(`${name}: syncOutbox with a report still being recorded`, () => {
    it('saves and reviews a report that is still being recorded, but does not post it', async () => {
      const calls: string[] = [];
      const h = await make([recording('r1', 1, { media: [voiceNote('m1')] })], {
        m1: 'x',
      });

      const result = await syncOutbox(
        h.store,
        gateway({
          submit: async () => {
            calls.push('submit');
          },
          uploadMedia: async (_id, media) => {
            calls.push(`upload:${media.id}`);
          },
          review: async () => {
            calls.push('review');
            return REVIEWED_OUTCOME;
          },
          publish: async () => {
            calls.push('publish');
          },
        }),
        OWNER,
        NOW,
      );

      expect(calls).toEqual(['submit', 'upload:m1', 'review']);
      expect(result).toEqual({ ...CLEAN, sent: 0, held: 1 });
      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.SAVED,
        review: REVIEWED_OUTCOME,
        needsReview: false,
      });
    });

    it('posts it once the resident taps Enviar', async () => {
      const h = await make([recording('r1', 1, { media: [voiceNote('m1')] })], {
        m1: 'x',
      });
      const sender = gateway();

      await syncOutbox(h.store, sender, OWNER, NOW);
      expect(sender.publish).not.toHaveBeenCalled();

      await h.store.update('r1', item => {
        item.capturing = false;
      });
      const result = await syncOutbox(h.store, sender, OWNER, NOW);

      expect(sender.publish).toHaveBeenCalledTimes(1);
      expect(sender.review).toHaveBeenCalledTimes(1);
      expect(result).toEqual(CLEAN);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.DONE);
    });

    it('posts a report left half-way after 30 minutes', async () => {
      const h = await make(
        [recording('r1', 31, { media: [voiceNote('m1')] })],
        { m1: 'x' },
      );
      const sender = gateway();

      const result = await syncOutbox(h.store, sender, OWNER, NOW);
      await syncOutbox(h.store, sender, OWNER, NOW);

      expect(result.sent).toBe(1);
      expect(sender.publish).toHaveBeenCalledTimes(1);
      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.DONE,
        capturing: false,
      });
    });

    it('does not post a report left half-way before 30 minutes', async () => {
      const h = await make(
        [recording('r1', 29, { media: [voiceNote('m1')] })],
        { m1: 'x' },
      );
      const sender = gateway();

      const result = await syncOutbox(h.store, sender, OWNER, NOW);

      expect(sender.publish).not.toHaveBeenCalled();
      expect(result.held).toBe(1);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.SAVED);
    });

    it('does not ask for a review of photos alone: nothing was said yet', async () => {
      const h = await make([recording('r1', 1, { media: [photo('f1')] })], {
        f1: 'x',
      });
      const sender = gateway();

      await syncOutbox(h.store, sender, OWNER, NOW);

      expect(sender.uploadMedia).toHaveBeenCalledTimes(1);
      expect(sender.review).not.toHaveBeenCalled();
      expect(await h.get('r1')).toMatchObject({
        review: null,
        needsReview: false,
      });
    });

    it('reviews the photos together with the first thing said', async () => {
      const typed = recording('r1', 1, {
        stage: SyncStage.SAVED,
        media: [photo('f1', true)],
        residentText: 'Hoy 4',
      });
      const spoken = recording('r2', 1, {
        stage: SyncStage.SAVED,
        media: [photo('f2', true), voiceNote('m1', true)],
      });
      const h = await make([typed, spoken]);
      const sender = gateway();

      await syncOutbox(h.store, sender, OWNER, NOW);

      expect(sender.review).toHaveBeenCalledTimes(2);
    });

    it('reviews again when something was added after the last review', async () => {
      const calls: string[] = [];
      const newer: ReviewOutcome = {
        ...REVIEWED_OUTCOME,
        missing: [],
        prompt: null,
      };
      const h = await make(
        [
          recording('r1', 1, {
            stage: SyncStage.SAVED,
            media: [voiceNote('m1', true), voiceNote('m2')],
            review: REVIEWED_OUTCOME,
            needsReview: true,
          }),
        ],
        { m2: '2' },
      );

      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async (_id, media) => {
            calls.push(`upload:${media.id}`);
          },
          review: async () => {
            calls.push('review');
            return newer;
          },
        }),
        OWNER,
        NOW,
      );

      expect(calls).toEqual(['upload:m2', 'review']);
      expect(await h.get('r1')).toMatchObject({
        review: newer,
        needsReview: false,
      });
    });

    it('a failed review does not hold the report back', async () => {
      const h = await make([
        recording('r1', 1, { capturing: false, residentText: SAID }),
      ]);
      const sender = gateway({
        review: async () => {
          throw new AppError('SERVER_ERROR', 'La revisión tardó demasiado.');
        },
      });

      const result = await syncOutbox(h.store, sender, OWNER, NOW);

      expect(sender.publish).toHaveBeenCalledTimes(1);
      expect(result.sent).toBe(1);
      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.DONE,
        needsReview: true,
      });
    });

    it('keeps a failed review on record and tries it again on the next run', async () => {
      const h = await make([recording('r1', 1, { residentText: SAID })]);

      const result = await syncOutbox(
        h.store,
        gateway({
          review: async () => {
            throw new AppError('SERVER_ERROR', 'La revisión tardó demasiado.');
          },
        }),
        OWNER,
        NOW,
      );

      expect(result).toEqual({ ...CLEAN, sent: 0, held: 1 });
      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.SAVED,
        needsReview: true,
        lastError: 'La revisión tardó demasiado.',
      });

      const sender = gateway();
      await syncOutbox(h.store, sender, OWNER, NOW);

      expect(sender.review).toHaveBeenCalledTimes(1);
      expect(await h.get('r1')).toMatchObject({
        needsReview: false,
        review: REVIEWED_OUTCOME,
        lastError: null,
      });
    });

    it('stops when the review hits a dead connection', async () => {
      const h = await make([
        recording('r1', 1, { capturing: false, residentText: SAID }),
        entry('r2', NOW.toISOString()),
      ]);
      const sender = gateway({
        review: async () => {
          throw new AppError('NETWORK');
        },
      });

      const result = await syncOutbox(h.store, sender, OWNER, NOW);

      expect(result.stoppedBy).toBe('NETWORK');
      expect(sender.publish).not.toHaveBeenCalled();
      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.SAVED,
        needsReview: true,
      });
      expect((await h.get('r2'))?.stage).toBe(SyncStage.PENDING);
    });

    it('waits for a new sign-in when the session expired during the review', async () => {
      const h = await make([
        recording('r1', 1, { capturing: false, residentText: SAID }),
      ]);

      const result = await syncOutbox(
        h.store,
        gateway({
          review: async () => {
            throw new AppError('UNAUTHORIZED');
          },
        }),
        OWNER,
        NOW,
      );

      expect(result.stoppedBy).toBe('UNAUTHORIZED');
      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.SAVED,
        needsReview: true,
      });
    });
  });

  describe(`${name}: syncOutbox while the resident keeps recording`, () => {
    it('keeps a capture added during a run, and reviews it on the next one', async () => {
      const h = await make([recording('r1', 1, { media: [voiceNote('m1')] })], {
        m1: '1',
      });

      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: () => h.captureAgain('r1', voiceNote('m2'), NOW),
        }),
        OWNER,
        NOW,
      );

      expect((await h.get('r1'))?.media).toEqual([
        voiceNote('m1', true),
        voiceNote('m2'),
      ]);
      expect((await h.get('r1'))?.needsReview).toBe(true);

      const uploads: string[] = [];
      const sender = gateway({
        uploadMedia: async (_id, media) => {
          uploads.push(media.id);
        },
      });
      await syncOutbox(h.store, sender, OWNER, NOW);

      expect(uploads).toEqual(['m2']);
      expect(sender.review).toHaveBeenCalledTimes(1);
      expect((await h.get('r1'))?.needsReview).toBe(false);
    });

    it('does not post a report finished while one of its captures was still on its way', async () => {
      const h = await make([recording('r1', 1, { media: [voiceNote('m1')] })], {
        m1: '1',
      });

      const first = gateway({
        uploadMedia: async () => {
          await h.captureAgain('r1', voiceNote('m2'), NOW);
          await h.store.update('r1', item => {
            item.capturing = false;
          });
        },
      });
      await syncOutbox(h.store, first, OWNER, NOW);

      expect(first.publish).not.toHaveBeenCalled();

      const uploads: string[] = [];
      const second = gateway({
        uploadMedia: async (_id, media) => {
          uploads.push(media.id);
        },
      });
      await syncOutbox(h.store, second, OWNER, NOW);

      expect(uploads).toEqual(['m2']);
      expect(second.publish).toHaveBeenCalledTimes(1);
      expect((await h.get('r1'))?.stage).toBe(SyncStage.DONE);
    });

    it('does not lose a capture that arrives while a report left half-way is being posted', async () => {
      const h = await make([
        recording('r1', 31, {
          stage: SyncStage.SAVED,
          media: [voiceNote('m1', true)],
          needsReview: false,
          review: REVIEWED_OUTCOME,
        }),
      ]);

      await syncOutbox(
        h.store,
        gateway({
          publish: () => h.captureAgain('r1', voiceNote('m2'), NOW),
        }),
        OWNER,
        NOW,
      );

      expect(await h.get('r1')).toMatchObject({
        stage: SyncStage.SAVED,
        needsReview: true,
      });

      const uploads: string[] = [];
      const sender = gateway({
        uploadMedia: async (_id, media) => {
          uploads.push(media.id);
        },
      });
      await syncOutbox(h.store, sender, OWNER, NOW);

      expect(uploads).toEqual(['m2']);
      expect(sender.review).toHaveBeenCalledTimes(1);
    });
  });

  describe(`${name}: pruneOutbox`, () => {
    it('drops old sent reports but never one that has not been sent', async () => {
      const old = (id: string, stage: SyncStage): OutboxEntry => ({
        ...entry(id, '2026-11-01T12:00:00.000Z', { stage }),
        submission: submission(id, '2026-11-01T12:00:00.000Z', '2026-11-01'),
      });
      const h = await make([
        old('sent-old', SyncStage.DONE),
        old('unsent-old', SyncStage.PENDING),
        entry('sent-recent', '2026-11-27T12:00:00.000Z', {
          stage: SyncStage.DONE,
        }),
      ]);

      await pruneOutbox(h.store, '2026-11-28');

      expect(await h.get('sent-old')).toBeUndefined();
      expect(await h.get('unsent-old')).toBeDefined();
      expect(await h.get('sent-recent')).toBeDefined();
    });
  });

  describe(`${name}: the stored file`, () => {
    it('accepts any stored file that knows its size', async () => {
      // The size the store reports is what tells a refusal without a status apart.
      const h = await make(
        [entry('r1', '2026-11-27T12:00:00.000Z', { media: [photo('m1')] })],
        { m1: 'cuatro' },
      );
      const sizes: number[] = [];

      await syncOutbox(
        h.store,
        gateway({
          uploadMedia: async (_id, _media, file) => {
            sizes.push(file.size);
          },
        }),
        OWNER,
      );

      expect(sizes).toEqual([6]);
    });
  });

  describe(`${name}: captures`, () => {
    it('a capture that reaches a posted report puts it back in the queue, with its file', async () => {
      const h = await make([
        recording('r1', 40, {
          stage: SyncStage.DONE,
          capturing: false,
          media: [voiceNote('m1', true)],
        }),
      ]);

      await h.captureAgain('r1', voiceNote('m2'), NOW);

      expect((await h.get('r1'))?.stage).toBe(SyncStage.SAVED);
      expect(await h.hasFile('m2')).toBe(true);
    });
  });
}
