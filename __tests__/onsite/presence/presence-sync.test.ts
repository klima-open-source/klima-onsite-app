/**
 * @jest-environment node
 */
import path from 'path';
import { AppError } from '~/core/errors';
import { PresenceKind } from '~/features/presence/types';
import type {
  OnsiteApi,
  OnsiteRequest,
  OnsiteResponse,
} from '../../../src/onsite/net/api';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import { SESSION_CHECK_EVERY_MS } from '../../../src/onsite/outbox/runner';
import { CATALOG_REFRESH_AFTER_MS } from '../../../src/onsite/presence/catalog';
import { createPresenceStore } from '../../../src/onsite/presence/presence-store';
import type { PresenceStore } from '../../../src/onsite/presence/presence-store';
import {
  createPresenceSync,
  PRESENCE_EVENT_MAX_AGE_MS,
  PresenceSyncSkip,
} from '../../../src/onsite/presence/presence-sync';
import type { PresenceSyncDeps } from '../../../src/onsite/presence/presence-sync';
import { UploadStop } from '../../../src/onsite/presence/uploader';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

const T0 = Date.parse('2026-12-02T14:00:00.000Z');
const FARM = {
  id: 'a',
  code: '0054',
  name: null,
  site: { latitude: 9.24, longitude: -74.75 },
  radiusM: 300,
};

interface Call {
  path: string;
  init: OnsiteRequest;
}

type Handler = (call: Call) => Promise<OnsiteResponse<unknown>>;

function answer(status: number, body: unknown): OnsiteResponse<unknown> {
  return { status, headers: new Headers({ etag: '"v1"' }), body };
}

/** The server as the client delivers it: the catalog and the facts, scriptable. */
function server(handlers: { farms?: Handler; events?: Handler } = {}) {
  const calls: Call[] = [];
  const farms: Handler = handlers.farms ?? (async () => answer(200, [FARM]));
  const events: Handler =
    handlers.events ??
    (async ({ init }) => {
      const body = init.body as { events: Array<{ id: string }> };
      return answer(200, {
        results: body.events.map(event => ({ id: event.id, outcome: 'guardado' })),
      });
    });
  const handle = async (route: string, init: OnsiteRequest) => {
    const call = { path: route, init };
    calls.push(call);
    return route.endsWith('/farms') ? farms(call) : events(call);
  };
  const api: OnsiteApi = {
    async request<T>(route: string, init: OnsiteRequest): Promise<T> {
      return (await handle(route, init)).body as T;
    },
    async requestRaw<T>(route: string, init: OnsiteRequest) {
      return (await handle(route, init)) as OnsiteResponse<T>;
    },
  };
  return { api, calls };
}

function phone(): PresenceStore {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return createPresenceStore(db);
}

function queueFor(store: PresenceStore, owner: string, count: number): void {
  let n = 0;
  store.forOwner(owner).track(
    state => ({
      state,
      facts: Array.from({ length: count }, (_, i) => ({
        farmId: 'a',
        kind: PresenceKind.ARRIVAL,
        occurredAt: T0 + i,
        radiusM: 300,
        mocked: null,
        elapsedMs: null,
        bootCount: null,
        autoTime: null,
        exitObserved: null,
      })),
    }),
    () => `${owner}-${(n += 1)}`,
  );
}

function sync(overrides: Partial<PresenceSyncDeps> & Pick<PresenceSyncDeps, 'api'>) {
  const store = phone();
  const deps: PresenceSyncDeps = {
    open: () => store,
    tokens: { epoch: () => 0 },
    ownerId: () => 'ana',
    isConnected: async () => true,
    newId: () => 'device-1',
    now: () => T0 + 60_000,
    ...overrides,
  };
  return { store, sync: createPresenceSync(deps) };
}

beforeEach(() => mockLogError.mockClear());

describe('a pass of the farm-entry record', () => {
  it('nobody signed in: nothing is opened, nothing is asked', async () => {
    const open = jest.fn();
    const { api, calls } = server();
    const { sync: s } = sync({ api, open, ownerId: () => null });
    expect(await s.run()).toMatchObject({
      ownerId: null,
      skipped: PresenceSyncSkip.NO_OWNER,
    });
    expect(open).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('no network: nothing is opened, nothing is asked', async () => {
    const open = jest.fn();
    const { api, calls } = server();
    const { sync: s } = sync({ api, open, isConnected: async () => false });
    expect((await s.run()).skipped).toBe(PresenceSyncSkip.OFFLINE);
    expect(open).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('a database that does not open is a skipped pass, logged, never a crash', async () => {
    const { api } = server();
    const { sync: s } = sync({
      api,
      open: () => {
        throw new Error('disco lleno');
      },
    });
    expect(await s.run()).toMatchObject({
      skipped: PresenceSyncSkip.STORAGE,
      retryLater: true,
    });
    expect(mockLogError).toHaveBeenCalledTimes(1);
  });

  it('brings the catalog when due, then sends the person’s facts, all as that person, with the phone’s id', async () => {
    const { api, calls } = server();
    const { store, sync: s } = sync({ api });
    queueFor(store, 'ana', 2);
    queueFor(store, 'beto', 1);

    const outcome = await s.run();

    expect(outcome).toEqual({
      ownerId: 'ana',
      skipped: null,
      upload: {
        sent: 2,
        dropped: 0,
        stoppedBy: null,
        noTerms: false,
        unknownFarm: false,
      },
      forbidden: false,
      retryLater: false,
      noTerms: false,
    });
    expect(calls.map(call => call.path)).toEqual([
      '/api/presence/farms',
      '/api/presence/events',
    ]);
    expect(calls.every(call => call.init.sentAs === 'ana')).toBe(true);
    const sent = calls[1].init.body as {
      events: Array<{ id: string; deviceId: string }>;
    };
    expect(sent.events.map(event => event.id)).toEqual(['ana-1', 'ana-2']);
    expect(sent.events.every(event => event.deviceId === 'device-1')).toBe(true);
    expect(store.forOwner('ana').farms().map(farm => farm.id)).toEqual(['a']);
    // Someone else's facts wait for their own session.
    expect(store.forOwner('beto').pending(10)).toHaveLength(1);
  });

  it('a catalog that is not due is not asked for', async () => {
    const { api, calls } = server();
    const { store, sync: s } = sync({ api });
    store.forOwner('ana').replaceCatalog([], '"v1"', T0);
    await s.run();
    expect(calls).toEqual([]);
    const later = createPresenceSync({
      open: () => store,
      api,
      tokens: { epoch: () => 0 },
      ownerId: () => 'ana',
      isConnected: async () => true,
      newId: () => 'device-1',
      now: () => T0 + CATALOG_REFRESH_AFTER_MS,
    });
    await later.run();
    expect(calls.map(call => call.init.headers)).toEqual([
      { 'If-None-Match': '"v1"' },
    ]);
  });

  it('an account refused by the catalog sends nothing and says so', async () => {
    const { api, calls } = server({
      farms: async () => {
        throw new AppError('FORBIDDEN');
      },
    });
    const { store, sync: s } = sync({ api });
    queueFor(store, 'ana', 1);
    expect(await s.run()).toMatchObject({ forbidden: true, upload: null });
    expect(calls.map(call => call.path)).toEqual(['/api/presence/farms']);
    expect(store.forOwner('ana').pending(10)).toHaveLength(1);
  });

  it('an account refused by the facts says so too', async () => {
    const { api } = server({
      events: async () => {
        throw new AppError('FORBIDDEN');
      },
    });
    const { store, sync: s } = sync({ api });
    queueFor(store, 'ana', 1);
    expect(await s.run()).toMatchObject({
      forbidden: true,
      upload: { stoppedBy: UploadStop.FORBIDDEN },
    });
  });

  it('a catalog that fails still lets the facts go, and asks for another pass later', async () => {
    const { api, calls } = server({
      farms: async () => {
        throw new AppError('NETWORK');
      },
    });
    const { store, sync: s } = sync({ api });
    queueFor(store, 'ana', 1);
    expect(await s.run()).toMatchObject({
      retryLater: true,
      upload: { sent: 1 },
    });
    expect(calls).toHaveLength(2);
  });

  it('a fact refused for terms not accepted is said to the caller', async () => {
    const { api } = server({
      events: async ({ init }) => {
        const body = init.body as { events: Array<{ id: string }> };
        return answer(200, {
          results: body.events.map(event => ({ id: event.id, outcome: 'sin_terminos' })),
        });
      },
    });
    const { store, sync: s } = sync({ api });
    queueFor(store, 'ana', 1);
    expect(await s.run()).toMatchObject({ noTerms: true, retryLater: false });
    expect(store.forOwner('ana').pending(10)).toEqual([]);
  });

  it('drops anyone’s facts older than the server keeps, before sending', async () => {
    const { api, calls } = server();
    const { store, sync: s } = sync({
      api,
      now: () => T0 + PRESENCE_EVENT_MAX_AGE_MS + 10,
    });
    store.forOwner('ana').replaceCatalog([], null, T0 + PRESENCE_EVENT_MAX_AGE_MS);
    queueFor(store, 'beto', 2);
    queueFor(store, 'ana', 1);
    await s.run();
    expect(store.forOwner('beto').pending(10)).toEqual([]);
    expect(store.forOwner('ana').pending(10)).toEqual([]);
    expect(calls).toEqual([]);
    expect(PRESENCE_EVENT_MAX_AGE_MS).toBe(15 * 24 * 60 * 60_000);
  });

  it('«cuenta_distinta»: the facts stay, and nothing more goes out in that session — one batch per session, never a loop (I-R4)', async () => {
    let epoch = 0;
    const { api, calls } = server({
      events: async ({ init }) => {
        const body = init.body as { events: Array<{ id: string }> };
        return answer(200, {
          results: body.events.map(event => ({ id: event.id, outcome: 'cuenta_distinta' })),
        });
      },
    });
    const { store, sync: s } = sync({ api, tokens: { epoch: () => epoch } });
    store.forOwner('ana').replaceCatalog([], null, T0 + 60_000);
    queueFor(store, 'ana', 3);
    await s.run();
    await s.run();
    await s.run();
    expect(calls.filter(call => call.path.endsWith('/events'))).toHaveLength(1);
    expect(store.forOwner('ana').pending(10)).toHaveLength(3);
    // A new session tries once more.
    epoch = 1;
    await s.run();
    await s.run();
    expect(calls.filter(call => call.path.endsWith('/events'))).toHaveLength(2);
  });

  it('a farm the server no longer has asks for the catalog again in the same pass (M-e)', async () => {
    const { api, calls } = server({
      events: async ({ init }) => {
        const body = init.body as { events: Array<{ id: string }> };
        return answer(200, {
          results: body.events.map(event => ({ id: event.id, outcome: 'granja_desconocida' })),
        });
      },
    });
    const { store, sync: s } = sync({ api });
    store.forOwner('ana').replaceCatalog([], '"v1"', T0 + 60_000);
    queueFor(store, 'ana', 1);
    await s.run();
    expect(calls.map(call => call.path)).toEqual([
      '/api/presence/events',
      '/api/presence/farms',
    ]);
  });

  it('the person changing mid-call stops the call in flight', async () => {
    jest.useFakeTimers();
    try {
      let owner = 'ana';
      let seen: AbortSignal | undefined;
      const { api } = server({
        events: ({ init }) =>
          new Promise((_, reject) => {
            seen = init.signal;
            init.signal?.addEventListener('abort', () =>
              reject(new AppError('NETWORK')),
            );
          }),
      });
      const { store, sync: s } = sync({ api, ownerId: () => owner });
      store.forOwner('ana').replaceCatalog([], null, T0 + 60_000);
      queueFor(store, 'ana', 1);

      const running = s.run();
      await jest.advanceTimersByTimeAsync(0);
      expect(seen?.aborted).toBe(false);
      owner = 'beto';
      await jest.advanceTimersByTimeAsync(SESSION_CHECK_EVERY_MS);

      expect(seen?.aborted).toBe(true);
      expect(await running).toMatchObject({
        ownerId: 'ana',
        retryLater: true,
      });
      expect(store.forOwner('ana').pending(10)).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('passes asked at once share one, plus one after', async () => {
    let calls = 0;
    const { api } = server({
      farms: async () => {
        calls += 1;
        return answer(200, []);
      },
    });
    const { store, sync: s } = sync({ api, now: () => T0 + CATALOG_REFRESH_AFTER_MS * 10 });
    store.forOwner('ana').replaceCatalog([], null, 0);
    await Promise.all([s.run(), s.run(), s.run()]);
    // The first pass brings the catalog; the follow-up finds it fresh.
    expect(calls).toBe(1);
  });
});
