/**
 * @jest-environment node
 */
import path from 'path';
import { AppError } from '~/core/errors';
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules';
import { PresenceKind, PresenceOutcome } from '~/features/presence/types';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type {
  BatchOutcome,
  PresenceGateway,
} from '../../../src/onsite/presence/gateway';
import { createPresenceStore } from '../../../src/onsite/presence/presence-store';
import type {
  PresenceOwnerStore,
  QueuedPresenceEvent,
} from '../../../src/onsite/presence/presence-store';
import {
  SERVER_FAILURES_BEFORE_STOP,
  UploadStop,
  uploadPresence,
} from '../../../src/onsite/presence/uploader';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

const T0 = Date.parse('2026-12-02T14:00:00.000Z');

function ownerStore(): PresenceOwnerStore {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return createPresenceStore(db).forOwner('ana');
}

/** Queues `count` facts of farm `a`, one a second from `from`, with ids `e1`, `e2`… */
function queue(store: PresenceOwnerStore, count: number, from = T0): void {
  let n = 0;
  store.track(
    state => ({
      state,
      facts: Array.from({ length: count }, (_, i) => ({
        farmId: 'a',
        kind: i % 2 === 0 ? PresenceKind.ARRIVAL : PresenceKind.DEPARTURE,
        occurredAt: from + i * 1000,
        radiusM: 450,
        mocked: false,
        elapsedMs: 1000 + i,
        bootCount: 7,
        autoTime: true,
        exitObserved: i % 2 === 0 ? null : true,
      })),
    }),
    () => `e${(n += 1)}`,
  );
}

type Answer = (
  batch: readonly QueuedPresenceEvent[],
) => Promise<BatchOutcome[]>;

function gatewayAnswering(answer: Answer) {
  const batches: QueuedPresenceEvent[][] = [];
  const gateway: PresenceGateway = {
    farms: async () => {
      throw new Error('not asked');
    },
    async sendEvents(batch) {
      batches.push([...batch]);
      return answer(batch);
    },
  };
  return { gateway, batches };
}

const allSaved: Answer = async batch =>
  batch.map(() => PresenceOutcome.STORED);

/** A refusal as the client gives it: the server's HTTP status in its context. */
function httpError(httpStatus: number): AppError {
  return new AppError('UNKNOWN', 'x', {
    context: { method: 'POST', url: '/api/presence/events', httpStatus },
  });
}

const failingWith =
  (error: AppError): Answer =>
  async () => {
    throw error;
  };

function upload(
  store: PresenceOwnerStore,
  gateway: PresenceGateway,
  stillOn: () => boolean = () => true,
) {
  return uploadPresence({ store, gateway, stillOn });
}

const done = (sent: number, dropped = 0) => ({
  sent,
  dropped,
  stoppedBy: null,
  noTerms: false,
  unknownFarm: false,
});

beforeEach(() => mockLogError.mockClear());

describe('uploading the farm-entry facts', () => {
  it('sends them oldest first, in batches the server takes, with their signals, and takes out what it answered', async () => {
    const store = ownerStore();
    queue(store, PRESENCE_MAX_EVENTS_PER_REQUEST + 3);
    const { gateway, batches } = gatewayAnswering(allSaved);

    expect(await upload(store, gateway)).toEqual(done(53));

    expect(batches.map(batch => batch.length)).toEqual([50, 3]);
    expect(batches[0][0]).toEqual({
      id: 'e1',
      ownerId: 'ana',
      farmId: 'a',
      kind: PresenceKind.ARRIVAL,
      occurredAt: '2026-12-02T14:00:00.000Z',
      radiusM: 450,
      mocked: false,
      elapsedMs: 1000,
      bootCount: 7,
      autoTime: true,
      exitObserved: null,
    });
    expect(batches[0][1].exitObserved).toBe(true);
    expect(store.pending(100)).toEqual([]);
  });

  it('nothing waiting: nothing is sent', async () => {
    const { gateway, batches } = gatewayAnswering(allSaved);
    expect(await upload(ownerStore(), gateway)).toEqual(done(0));
    expect(batches).toEqual([]);
  });

  it('every outcome is final — a daily cap, missing terms, an unknown farm; those not kept are logged by count, never by content', async () => {
    const store = ownerStore();
    queue(store, 5);
    const { gateway, batches } = gatewayAnswering(async () => [
      PresenceOutcome.STORED,
      PresenceOutcome.NO_TERMS,
      PresenceOutcome.DAILY_CAP,
      PresenceOutcome.UNKNOWN_FARM,
      null,
    ]);

    expect(await upload(store, gateway)).toEqual({
      ...done(5),
      noTerms: true,
      unknownFarm: true,
    });

    // Never sent again: a capped or refused fact is not retried.
    expect(batches).toHaveLength(1);
    expect(store.pending(10)).toEqual([]);
    expect(mockLogError).toHaveBeenCalledTimes(1);
    const [scope, error] = mockLogError.mock.calls[0] as [string, Error];
    expect(scope).toBe('presence');
    expect(error.message).toBe(
      'El servidor no guardó 4 ingresos: sin_terminos 1, tope_diario 1, granja_desconocida 1, desconocido 1.',
    );
  });

  it('«cuenta_distinta» keeps those facts under their owner, takes out the rest, stops the run and says so once (I-R4)', async () => {
    const store = ownerStore();
    queue(store, PRESENCE_MAX_EVENTS_PER_REQUEST + 5);
    const { gateway, batches } = gatewayAnswering(async batch =>
      batch.map((event, i) =>
        i < 2 ? PresenceOutcome.STORED : PresenceOutcome.OTHER_ACCOUNT,
      ),
    );

    expect(await upload(store, gateway)).toEqual({
      ...done(2),
      stoppedBy: UploadStop.OTHER_ACCOUNT,
    });

    // One batch, then nothing more: the queue is never drained.
    expect(batches).toHaveLength(1);
    expect(store.pending(100)).toHaveLength(PRESENCE_MAX_EVENTS_PER_REQUEST + 3);
    expect(
      mockLogError.mock.calls.map(([, error]) => (error as Error).message),
    ).toEqual([
      'El servidor dice que 48 ingresos son de otra cuenta: se guardan a nombre de su dueño y no se envían con esta sesión.',
    ]);
  });

  it('a 403 stops at once and keeps the facts', async () => {
    const store = ownerStore();
    queue(store, 3);
    const { gateway, batches } = gatewayAnswering(failingWith(httpError(403)));
    expect(await upload(store, gateway)).toEqual({
      ...done(0),
      stoppedBy: UploadStop.FORBIDDEN,
    });
    expect(batches).toHaveLength(1);
    expect(store.pending(10)).toHaveLength(3);
  });

  it('a 401, no answer or no network stops the run and keeps the batch', async () => {
    for (const error of [
      httpError(401),
      new AppError('NETWORK'),
      new AppError('UNKNOWN'),
    ]) {
      const store = ownerStore();
      queue(store, 3);
      const { gateway, batches } = gatewayAnswering(failingWith(error));
      expect([error.message, await upload(store, gateway)]).toEqual([
        error.message,
        { ...done(0), stoppedBy: UploadStop.RETRY_LATER },
      ]);
      expect(batches).toHaveLength(1);
      expect(store.pending(10)).toHaveLength(3);
    }
  });

  it('the status decides, not the words: a 500 whose body says «FORBIDDEN» is passing', async () => {
    const store = ownerStore();
    queue(store, 1);
    const error = new AppError('FORBIDDEN', 'x', {
      context: { method: 'POST', url: '/x', httpStatus: 500 },
    });
    const { gateway } = gatewayAnswering(failingWith(error));
    expect((await upload(store, gateway)).stoppedBy).not.toBe(
      UploadStop.FORBIDDEN,
    );
    expect(store.pending(10)).toHaveLength(1);
  });

  it('a batch the server cannot read (400) is sent again one by one; a single one it cannot read is dropped', async () => {
    const store = ownerStore();
    queue(store, 3);
    const { gateway, batches } = gatewayAnswering(async batch => {
      if (batch.length > 1 || batch[0].id === 'e2') throw httpError(400);
      return [PresenceOutcome.STORED];
    });

    expect(await upload(store, gateway)).toEqual(done(2, 1));

    expect(batches.map(batch => batch.map(event => event.id))).toEqual([
      ['e1', 'e2', 'e3'],
      ['e1'],
      ['e2', 'e3'],
      ['e2'],
      ['e3'],
    ]);
    expect(store.pending(10)).toEqual([]);
    expect(
      mockLogError.mock.calls.map(([, error]) => (error as Error).message),
    ).toEqual(['El servidor no pudo leer un ingreso; se descarta.']);
  });

  it('after a fact that failed alone, whole batches again: one bad fact never means a request per fact (M-a)', async () => {
    const store = ownerStore();
    queue(store, PRESENCE_MAX_EVENTS_PER_REQUEST + 10);
    const { gateway, batches } = gatewayAnswering(async batch => {
      if (batch.some(event => event.id === 'e1')) throw httpError(500);
      return batch.map(() => PresenceOutcome.STORED);
    });
    await upload(store, gateway);
    // The batch with e1, e1 alone (skipped), then e2 alone and back to whole batches.
    expect(batches.map(batch => batch.length)).toEqual([50, 1, 1, 50, 8]);
    expect(store.pending(100).map(event => event.id)).toEqual(['e1']);
  });

  it('a fact that makes the server fail (5xx) never holds back the rest: split, skipped, kept for later', async () => {
    const store = ownerStore();
    queue(store, 4);
    const { gateway, batches } = gatewayAnswering(async batch => {
      if (batch.some(event => event.id === 'e2')) throw httpError(500);
      return batch.map(() => PresenceOutcome.STORED);
    });

    expect(await upload(store, gateway)).toEqual(done(3));

    expect(batches.map(batch => batch.map(event => event.id))).toEqual([
      ['e1', 'e2', 'e3', 'e4'],
      ['e1'],
      ['e2', 'e3', 'e4'],
      ['e2'],
      ['e3'],
      ['e4'],
    ]);
    expect(store.pending(10).map(event => event.id)).toEqual(['e2']);
  });

  it('a server that keeps failing stops the run after a few, never a request per fact', async () => {
    const store = ownerStore();
    queue(store, 20);
    for (const status of [500, 503, 404, 409]) {
      const { gateway, batches } = gatewayAnswering(
        failingWith(httpError(status)),
      );
      expect([status, (await upload(store, gateway)).stoppedBy]).toEqual([
        status,
        UploadStop.RETRY_LATER,
      ]);
      expect(batches).toHaveLength(1 + SERVER_FAILURES_BEFORE_STOP);
    }
    expect(store.pending(50)).toHaveLength(20);
  });

  it('a person who changed mid-run stops it before the next call', async () => {
    const store = ownerStore();
    queue(store, PRESENCE_MAX_EVENTS_PER_REQUEST + 1);
    let on = true;
    const { gateway, batches } = gatewayAnswering(async batch => {
      on = false;
      return batch.map(() => PresenceOutcome.STORED);
    });

    expect(await upload(store, gateway, () => on)).toEqual({
      ...done(50),
      stoppedBy: UploadStop.RETRY_LATER,
    });
    expect(batches).toHaveLength(1);
    expect(store.pending(10)).toHaveLength(1);
  });

  it('a person already gone sends nothing', async () => {
    const store = ownerStore();
    queue(store, 1);
    const { gateway, batches } = gatewayAnswering(allSaved);
    expect((await upload(store, gateway, () => false)).stoppedBy).toBe(
      UploadStop.RETRY_LATER,
    );
    expect(batches).toEqual([]);
  });

  it('a store that does not take facts out stops the run instead of sending them for ever', async () => {
    const store = ownerStore();
    queue(store, 2);
    const stuck: PresenceOwnerStore = { ...store, remove: () => undefined };
    const { gateway, batches } = gatewayAnswering(allSaved);
    expect((await upload(stuck, gateway)).stoppedBy).toBe(
      UploadStop.RETRY_LATER,
    );
    expect(batches).toHaveLength(1);
  });
});
