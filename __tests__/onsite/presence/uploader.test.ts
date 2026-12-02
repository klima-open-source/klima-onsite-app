/**
 * @jest-environment node
 */
import path from 'path';
import { AppError } from '~/core/errors';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules';
import { PresenceKind, PresenceOutcome } from '~/features/presence/types';
import type {
  BatchOutcome,
  OutgoingPresenceEvent,
  PresenceGateway,
} from '../../../src/onsite/presence/gateway';
import { createPresenceStore } from '../../../src/onsite/presence/presence-store';
import type { PresenceOwnerStore } from '../../../src/onsite/presence/presence-store';
import type { PresenceEvent } from '../../../src/onsite/presence/tracker';
import {
  PRESENCE_EVENT_MAX_AGE_MS,
  UploadStop,
  uploadPresence,
} from '../../../src/onsite/presence/uploader';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

const T0 = Date.parse('2026-12-02T14:00:00.000Z');
const NOW = T0 + 60 * 60_000;

function ownerStore(): PresenceOwnerStore {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return createPresenceStore(db).forOwner('ana');
}

/** Queues `count` facts of farm `a`, one a second from `from`, with ids `e1`, `e2`… */
function queue(
  store: PresenceOwnerStore,
  count: number,
  from = T0,
  prefix = 'e',
): void {
  let n = 0;
  const events: PresenceEvent[] = Array.from({ length: count }, (_, i) => ({
    farmId: 'a',
    kind: i % 2 === 0 ? PresenceKind.ARRIVAL : PresenceKind.DEPARTURE,
    occurredAt: from + i * 1000,
  }));
  store.track(state => ({ state, events }), () => `${prefix}${(n += 1)}`);
}

type Answer = (batch: readonly OutgoingPresenceEvent[]) => Promise<BatchOutcome[]>;

function gatewayAnswering(...answers: Answer[]) {
  const batches: OutgoingPresenceEvent[][] = [];
  const gateway: PresenceGateway = {
    farms: async () => {
      throw new Error('not asked');
    },
    async sendEvents(batch) {
      batches.push([...batch]);
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (!answer) throw new Error('no answer');
      return answer(batch);
    },
  };
  return { gateway, batches };
}

const allSaved: Answer = async batch => batch.map(() => PresenceOutcome.STORED);
const failing =
  (code: ConstructorParameters<typeof AppError>[0]): Answer =>
  async () => {
    throw new AppError(code);
  };

function upload(
  store: PresenceOwnerStore,
  gateway: PresenceGateway,
  stillOn: () => boolean = () => true,
) {
  return uploadPresence({ store, gateway, now: () => NOW, stillOn });
}

beforeEach(() => mockLogError.mockClear());

describe('uploading the farm-entry facts', () => {
  it('sends them oldest first, in batches the server takes, and takes out what it answered', async () => {
    const store = ownerStore();
    queue(store, PRESENCE_MAX_EVENTS_PER_REQUEST + 3);
    const { gateway, batches } = gatewayAnswering(allSaved);

    const result = await upload(store, gateway);

    expect(result).toEqual({ sent: 53, dropped: 0, stoppedBy: null,
      noTerms: false,
    });
    expect(batches.map(batch => batch.length)).toEqual([50, 3]);
    expect(batches[0][0]).toEqual({
      id: 'e1',
      farmId: 'a',
      kind: PresenceKind.ARRIVAL,
      occurredAt: '2026-12-02T14:00:00.000Z',
      radiusM: null,
    });
    expect(store.pending(100)).toEqual([]);
  });

  it('sends the radius of the farm as the phone has it', async () => {
    const store = ownerStore();
    store.replaceCatalog(
      [{ id: 'a', code: '0054', site: { latitude: 9, longitude: -74 }, radiusM: 450 }],
      null,
      T0,
    );
    queue(store, 1);
    const { gateway, batches } = gatewayAnswering(allSaved);
    await upload(store, gateway);
    expect(batches[0][0].radiusM).toBe(450);
  });

  it('nothing waiting: nothing is sent', async () => {
    const { gateway, batches } = gatewayAnswering(allSaved);
    expect(await upload(ownerStore(), gateway)).toEqual({
      sent: 0,
      dropped: 0,
      stoppedBy: null,
      noTerms: false,
    });
    expect(batches).toEqual([]);
  });

  it('every outcome is final — a daily cap and missing terms too; those not kept are logged by count, never by content', async () => {
    const store = ownerStore();
    queue(store, 4);
    const { gateway, batches } = gatewayAnswering(async () => [
      PresenceOutcome.STORED,
      PresenceOutcome.NO_TERMS,
      PresenceOutcome.DAILY_CAP,
      null,
    ]);

    expect(await upload(store, gateway)).toEqual({
      sent: 4,
      dropped: 0,
      stoppedBy: null,
      noTerms: true,
    });
    // Never sent again: a capped or refused fact is not retried.
    expect(batches).toHaveLength(1);

    expect(store.pending(10)).toEqual([]);
    expect(mockLogError).toHaveBeenCalledTimes(1);
    const [scope, error] = mockLogError.mock.calls[0] as [string, Error];
    expect(scope).toBe('presence');
    expect(error.message).toBe(
      'El servidor no guardó 3 ingresos: sin_terminos 1, tope_diario 1, desconocido 1.',
    );
  });

  it('a failure keeps the batch for later and stops the run', async () => {
    for (const code of [
      'NETWORK',
      'SERVER_ERROR',
      'UNAUTHORIZED',
      'UNKNOWN',
    ] as const) {
      const store = ownerStore();
      queue(store, 3);
      const { gateway, batches } = gatewayAnswering(failing(code));
      expect([code, await upload(store, gateway)]).toEqual([
        code,
        { sent: 0, dropped: 0, stoppedBy: UploadStop.RETRY_LATER,
      noTerms: false,
    },
      ]);
      expect(batches).toHaveLength(1);
      expect(store.pending(10)).toHaveLength(3);
    }
  });

  it('an account that does not record entries stops at once and keeps the facts', async () => {
    const store = ownerStore();
    queue(store, 3);
    const { gateway, batches } = gatewayAnswering(failing('FORBIDDEN'));
    expect(await upload(store, gateway)).toEqual({
      sent: 0,
      dropped: 0,
      stoppedBy: UploadStop.FORBIDDEN,
      noTerms: false,
    });
    expect(batches).toHaveLength(1);
    expect(store.pending(10)).toHaveLength(3);
  });

  it('a batch the server cannot read is sent again one by one; a single one it cannot read is dropped', async () => {
    const store = ownerStore();
    queue(store, 3);
    const { gateway, batches } = gatewayAnswering(async batch => {
      if (batch.length > 1 || batch[0].id === 'e2') {
        throw new AppError('BAD_REQUEST');
      }
      return [PresenceOutcome.STORED];
    });

    expect(await upload(store, gateway)).toEqual({
      sent: 2,
      dropped: 1,
      stoppedBy: null,
      noTerms: false,
    });

    expect(batches.map(batch => batch.map(event => event.id))).toEqual([
      ['e1', 'e2', 'e3'],
      ['e1'],
      ['e2'],
      ['e3'],
    ]);
    expect(store.pending(10)).toEqual([]);
    expect(
      mockLogError.mock.calls.map(([, error]) => (error as Error).message),
    ).toEqual(['El servidor no pudo leer un ingreso; se descarta.']);
  });

  it('facts older than the server keeps are dropped before sending, with a log line', async () => {
    const store = ownerStore();
    queue(store, 2, NOW - PRESENCE_EVENT_MAX_AGE_MS - 5_000);
    queue(store, 1, NOW - 1_000, 'n');
    const { gateway, batches } = gatewayAnswering(allSaved);

    expect(await upload(store, gateway)).toEqual({
      sent: 1,
      dropped: 2,
      stoppedBy: null,
      noTerms: false,
    });
    expect(batches).toHaveLength(1);
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(PRESENCE_EVENT_MAX_AGE_MS).toBe(15 * 24 * 60 * 60_000);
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
      sent: 50,
      dropped: 0,
      stoppedBy: UploadStop.RETRY_LATER,
      noTerms: false,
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
