/**
 * @jest-environment node
 */
import { PresenceKind } from '~/features/presence/types';
import path from 'path';
import type { PresenceFarm } from '~/features/visits/presence';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import {
  createPresenceStore,
  PresenceConsent,
} from '../../../src/onsite/presence/presence-store';
import {
  EMPTY_TRACKER,
  FarmPhase,
  UNKNOWN_SIGNALS,
} from '../../../src/onsite/presence/tracker';
import type {
  PresenceEvent,
  TrackerState,
} from '../../../src/onsite/presence/tracker';
import type { PresenceFact } from '../../../src/onsite/presence/evidence';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

const ANA = 'ana';
const BETO = 'beto';
const T0 = Date.parse('2026-12-02T14:00:00.000Z');

function freshDb(file = path.join(tempDir(), 'onsite.db')): SqlDb {
  const { db } = openNodeSqlite(file);
  migrateOnsiteDb(db);
  return db;
}

function counter(prefix = 'e'): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}${n}`;
  };
}

const entered = (farmId: string, occurredAt: number): PresenceEvent => ({
  farmId,
  kind: PresenceKind.ARRIVAL,
  occurredAt,
});
const left = (farmId: string, occurredAt: number): PresenceEvent => ({
  farmId,
  kind: PresenceKind.DEPARTURE,
  occurredAt,
});

/** What the tracker remembers of a farm, seen at `at` (no signals known). */
function memoryAt(phase: FarmPhase, at: number) {
  const moment = { at, signals: UNKNOWN_SIGNALS };
  return {
    phase,
    since: moment,
    lastSeen: moment,
    mockedAny: false,
    watchEpoch: null,
    exited: null,
  };
}

const UNKNOWN_EVIDENCE = {
  radiusM: null,
  exitObserved: null,
  mocked: null,
  elapsedMs: null,
  bootCount: null,
  autoTime: null,
};

function fact(event: PresenceEvent, evidence = UNKNOWN_EVIDENCE): PresenceFact {
  return { ...event, ...evidence };
}

/** A step that records `events` (with no evidence) and moves the state to `next`. */
function recording(
  events: readonly PresenceEvent[],
  next: TrackerState = { lastFixAt: T0, lastFixSignals: null, farms: {} },
) {
  return () => ({ state: next, facts: events.map(event => fact(event)) });
}

function columnsOf(db: SqlDb, table: string): string[] {
  return db
    .execute(`PRAGMA table_info(${table})`)
    .rows.map(row => String(row.name));
}

const FARM_A: PresenceFarm = {
  id: 'a',
  code: '0054',
  site: { latitude: 9.24, longitude: -74.75 },
  radiusM: 300,
};
const FARM_B: PresenceFarm = {
  id: 'b',
  code: '0071',
  site: { latitude: 9.5, longitude: -75.1 },
  radiusM: 450,
};

beforeEach(() => mockLogError.mockClear());

describe('the presence tables', () => {
  it('the queue keeps who, which farm, which way, when and the clock and simulation signals: no column for a position', () => {
    const db = freshDb();
    expect(columnsOf(db, 'presence_events')).toEqual([
      'id',
      'owner_id',
      'farm_id',
      'kind',
      'occurred_at',
      'radius_m',
      'mocked',
      'elapsed_ms',
      'boot_count',
      'auto_time',
      'exit_observed',
    ]);
    expect(columnsOf(db, 'presence_events').join(' ')).not.toMatch(
      /lat|lon|lng|accura|distan|position|coord/i,
    );
  });

  it('only the farm catalog has coordinates, and they are the farms’ own points', () => {
    const db = freshDb();
    const tables = db
      .execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'presence_%' ORDER BY name",
      )
      .rows.map(row => String(row.name));
    expect(tables).toEqual(['presence_events', 'presence_farms']);
    expect(columnsOf(db, 'presence_farms')).toEqual([
      'owner_id',
      'farm_id',
      'code',
      'latitude',
      'longitude',
      'radius_m',
    ]);
  });

  it('a kind the tracker does not make cannot be queued', () => {
    const db = freshDb();
    expect(() =>
      db.execute(
        'INSERT INTO presence_events (id, owner_id, farm_id, kind, occurred_at) VALUES (?, ?, ?, ?, ?)',
        ['x', ANA, 'a', 'visto', '2026-12-02T14:00:00.000Z'],
      ),
    ).toThrow(/CHECK/);
    Object.values(PresenceKind).forEach((kind, i) =>
      db.execute(
        'INSERT INTO presence_events (id, owner_id, farm_id, kind, occurred_at) VALUES (?, ?, ?, ?, ?)',
        [`k${i}`, ANA, 'a', kind, '2026-12-02T14:00:00.000Z'],
      ),
    );
  });
});

describe('the presence store: tracking and the queue', () => {
  it('the state and the events of one reading are kept together', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    const next: TrackerState = {
      lastFixAt: T0 + 120_000,
      // The last reading's clock signals: times and flags, no position.
      lastFixSignals: { mocked: false, elapsedMs: 5_000_000, bootCount: 7, autoTime: true },
      farms: { a: memoryAt(FarmPhase.INSIDE, T0) },
    };

    store.track(recording([entered('a', T0)], next), counter());

    expect(store.tracker()).toEqual(next);
    expect(store.pending(50)).toEqual([
      {
        id: 'e1',
        ownerId: ANA,
        farmId: 'a',
        kind: PresenceKind.ARRIVAL,
        occurredAt: '2026-12-02T14:00:00.000Z',
        ...UNKNOWN_EVIDENCE,
      },
    ]);
  });

  it('a step that throws keeps neither the state nor any event', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    let ids = 0;
    const failingId = () => {
      ids += 1;
      if (ids === 2) throw new Error('el teléfono se apagó');
      return `e${ids}`;
    };

    expect(() =>
      store.track(
        recording([entered('a', T0), entered('b', T0)], {
          lastFixAt: T0,
          lastFixSignals: null,
          farms: { a: memoryAt(FarmPhase.INSIDE, T0) },
        }),
        failingId,
      ),
    ).toThrow('el teléfono se apagó');

    expect(store.tracker()).toEqual(EMPTY_TRACKER);
    expect(store.pending(50)).toEqual([]);
  });

  it('the step sees the state as it is kept', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    const first: TrackerState = { lastFixAt: T0, lastFixSignals: null, farms: {} };
    store.track(recording([], first), counter());
    const seen: TrackerState[] = [];
    store.track(state => {
      seen.push(state);
      return { state, facts: [] };
    }, counter());
    expect(seen).toEqual([first]);
  });

  it('the queue comes out oldest first, at most as many as asked', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    store.track(
      recording([
        left('a', T0 + 3_000),
        entered('b', T0 + 1_000),
        entered('c', T0 + 2_000),
      ]),
      counter(),
    );
    expect(store.pending(2).map(event => event.farmId)).toEqual(['b', 'c']);
    expect(store.pending(50).map(event => event.farmId)).toEqual([
      'b',
      'c',
      'a',
    ]);
  });

  it('removing takes out exactly the ids given', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    store.track(
      recording([entered('a', T0), entered('b', T0 + 1), left('a', T0 + 2)]),
      counter(),
    );
    store.remove(['e1', 'e3', 'missing']);
    expect(store.pending(50).map(event => event.id)).toEqual(['e2']);
    store.remove([]);
    expect(store.pending(50)).toHaveLength(1);
  });

  it('the signals are kept as given, and a value a column cannot hold is kept as unknown', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    let n = 0;
    store.track(
      () => ({
        state: EMPTY_TRACKER,
        facts: [
          fact(entered('a', T0), {
            radiusM: 300,
            mocked: true,
            elapsedMs: 123_456,
            bootCount: 7,
            autoTime: false,
          }),
          fact(entered('b', T0 + 1), {
            radiusM: 50,
            mocked: null,
            elapsedMs: -5,
            bootCount: 1.5,
            autoTime: null,
          }),
        ],
      }),
      () => `e${(n += 1)}`,
    );
    const [first, second] = store.pending(10);
    expect(first).toMatchObject({
      radiusM: 300,
      mocked: true,
      elapsedMs: 123_456,
      bootCount: 7,
      autoTime: false,
    });
    expect(second).toMatchObject(UNKNOWN_EVIDENCE);
  });
});

describe('the presence store: exitObserved is fixed when a departure is queued', () => {
  it('a departure keeps exactly the claim it was queued with; an arrival has none', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    let n = 0;
    store.track(
      () => ({
        state: EMPTY_TRACKER,
        facts: [
          fact(entered('a', T0), { ...UNKNOWN_EVIDENCE, exitObserved: true }),
          fact(left('a', T0 + 1), { ...UNKNOWN_EVIDENCE, exitObserved: true }),
          fact(left('b', T0 + 2), { ...UNKNOWN_EVIDENCE, exitObserved: null }),
        ],
      }),
      () => `e${(n += 1)}`,
    );
    expect(store.pending(10).map(event => [event.kind, event.exitObserved])).toEqual([
      [PresenceKind.ARRIVAL, null],
      [PresenceKind.DEPARTURE, true],
      [PresenceKind.DEPARTURE, false],
    ]);
  });

  it('the store has no way to change a queued fact: the first claim is the one that goes out', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    const changers = Object.keys(store).filter(name => /update|set|patch|rewrite|correct/i.test(name));
    expect(changers).toEqual([]);
  });
});

describe('the presence store: old facts, anyone’s', () => {
  it('facts older than the cutoff are dropped for every person, counted and logged without their content', () => {
    const phone = createPresenceStore(freshDb());
    phone.forOwner(ANA).track(
      recording([entered('a', T0 - 1), entered('b', T0)]),
      counter('ana'),
    );
    phone.forOwner(BETO).track(recording([entered('c', T0 - 1)]), counter('beto'));

    expect(phone.dropOlderThanForEveryone(T0)).toBe(2);

    expect(phone.forOwner(ANA).pending(50).map(event => event.farmId)).toEqual(['b']);
    expect(phone.forOwner(BETO).pending(50)).toEqual([]);
    expect(mockLogError).toHaveBeenCalledTimes(1);
    const [scope, error] = mockLogError.mock.calls[0] as [string, Error];
    expect(scope).toBe('presence');
    expect(error.message).toBe(
      'Se descartaron 2 ingresos sin enviar por antiguos.',
    );
    // Nothing old: nothing logged.
    expect(phone.dropOlderThanForEveryone(T0)).toBe(0);
    expect(mockLogError).toHaveBeenCalledTimes(1);
  });
});

describe('the presence store: one person never sees another’s', () => {
  it('queues, states, catalogs and decisions are per person', () => {
    const phone = createPresenceStore(freshDb());
    const ana = phone.forOwner(ANA);
    const beto = phone.forOwner(BETO);
    ana.track(
      recording([entered('a', T0)], {
        lastFixAt: T0,
        lastFixSignals: null,
        farms: { a: memoryAt(FarmPhase.INSIDE, T0) },
      }),
      counter('ana'),
    );
    ana.replaceCatalog([FARM_A], 'etag-ana', T0);
    ana.saveConsent(PresenceConsent.ACCEPTED);

    expect(beto.pending(50)).toEqual([]);
    expect(beto.tracker()).toEqual(EMPTY_TRACKER);
    expect(beto.farms()).toEqual([]);
    expect(beto.catalogMeta()).toBeNull();
    expect(beto.consent()).toBeNull();
    // Removing someone else's id touches nothing of theirs.
    beto.remove(['ana1']);
    expect(ana.pending(50)).toHaveLength(1);
  });

  it('forgetting a person’s tracker keeps their queue and leaves others alone', () => {
    const phone = createPresenceStore(freshDb());
    const inside: TrackerState = {
      lastFixAt: T0,
      lastFixSignals: null,
      farms: { a: memoryAt(FarmPhase.INSIDE, T0) },
    };
    phone.forOwner(ANA).track(recording([entered('a', T0)], inside), counter());
    phone.forOwner(BETO).track(recording([], inside), counter('b'));

    phone.forOwner(ANA).forgetTracker();

    expect(phone.forOwner(ANA).tracker()).toEqual(EMPTY_TRACKER);
    expect(phone.forOwner(ANA).pending(50)).toHaveLength(1);
    expect(phone.forOwner(BETO).tracker()).toEqual(inside);
  });
});

describe('the presence store: the farm catalog', () => {
  it('keeps the farms with their version and when they came', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    store.replaceCatalog([FARM_B, FARM_A], '"v1"', T0);
    expect(store.farms()).toEqual([FARM_A, FARM_B]);
    expect(store.catalogMeta()).toEqual({ etag: '"v1"', fetchedAt: T0 });
  });

  it('a new catalog replaces the old one whole', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    store.replaceCatalog([FARM_A, FARM_B], '"v1"', T0);
    store.replaceCatalog([FARM_B], null, T0 + 1);
    expect(store.farms()).toEqual([FARM_B]);
    expect(store.catalogMeta()).toEqual({ etag: null, fetchedAt: T0 + 1 });
  });

  it('an unchanged catalog only moves its time', () => {
    const store = createPresenceStore(freshDb()).forOwner(ANA);
    store.replaceCatalog([FARM_A], '"v1"', T0);
    store.touchCatalog(T0 + 5);
    expect(store.farms()).toEqual([FARM_A]);
    expect(store.catalogMeta()).toEqual({ etag: '"v1"', fetchedAt: T0 + 5 });
  });

  it('an unreadable version note reads as no catalog yet', () => {
    const db = freshDb();
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      `presence_catalog:${ANA}`,
      '{roto',
    ]);
    expect(createPresenceStore(db).forOwner(ANA).catalogMeta()).toBeNull();
  });
});

describe('the presence store: what survives', () => {
  it('everything is read back by a new connection (the app killed and opened again)', () => {
    const file = path.join(tempDir(), 'onsite.db');
    const first = createPresenceStore(freshDb(file)).forOwner(ANA);
    const state: TrackerState = {
      lastFixAt: T0,
      lastFixSignals: null,
      farms: { a: memoryAt(FarmPhase.ARRIVING, T0) },
    };
    first.track(recording([entered('b', T0)], state), counter());
    first.replaceCatalog([FARM_A], '"v1"', T0);
    first.saveConsent(PresenceConsent.DECLINED);

    const again = createPresenceStore(freshDb(file)).forOwner(ANA);
    expect(again.tracker()).toEqual(state);
    expect(again.pending(50)).toHaveLength(1);
    expect(again.farms()).toEqual([FARM_A]);
    expect(again.consent()).toBe(PresenceConsent.DECLINED);
  });

  it('an unreadable tracker state starts over, and says so', () => {
    const db = freshDb();
    for (const bad of [
      '{roto',
      '{"lastFixAt":"ayer","farms":{}}',
      '{"lastFixAt":null,"farms":{"a":{"phase":"volando","since":1}}}',
      '{"lastFixAt":null,"farms":{"a":{"phase":"inside","since":"x","lastSeenAt":1}}}',
      '{"lastFixAt":null,"farms":{"a":{"phase":"inside","since":1}}}',
      // A memory whose signals are not readable is not one either.
      '{"lastFixAt":null,"farms":{"a":{"phase":"inside","since":{"at":1,"signals":{"mocked":"sí"}},"lastSeen":{"at":1,"signals":{"mocked":null,"elapsedMs":null,"bootCount":null,"autoTime":null}},"mockedAny":false,"watchEpoch":null,"exited":null}}}',
    ]) {
      db.execute(
        `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [`presence_tracker:${ANA}`, bad],
      );
      mockLogError.mockClear();
      expect([bad, createPresenceStore(db).forOwner(ANA).tracker()]).toEqual([
        bad,
        EMPTY_TRACKER,
      ]);
      expect(mockLogError).toHaveBeenCalledTimes(1);
    }
  });

  it('an unknown decision reads as none', () => {
    const db = freshDb();
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      `presence_consent:${ANA}`,
      'quizas',
    ]);
    expect(createPresenceStore(db).forOwner(ANA).consent()).toBeNull();
  });
});

describe('the presence store: the pause for terms not accepted', () => {
  it('is kept per person, and an unreadable one is none', () => {
    const db = freshDb();
    const phone = createPresenceStore(db);
    expect(phone.forOwner(ANA).pausedAt()).toBeNull();
    phone.forOwner(ANA).pause(T0);
    expect(phone.forOwner(ANA).pausedAt()).toBe(T0);
    expect(phone.forOwner(BETO).pausedAt()).toBeNull();
    db.execute('UPDATE onsite_kv SET value = ? WHERE key = ?', [
      'ayer',
      `presence_paused:${ANA}`,
    ]);
    expect(phone.forOwner(ANA).pausedAt()).toBeNull();
  });
});

describe('the presence store: the phone’s id', () => {
  it('is made once per phone, the same for every person and every connection', () => {
    const file = path.join(tempDir(), 'onsite.db');
    const phone = createPresenceStore(freshDb(file));
    let made = 0;
    const newId = () => {
      made += 1;
      return `device-${made}`;
    };
    const id = phone.deviceId(newId);
    expect(id).toBe('device-1');
    expect(phone.deviceId(newId)).toBe(id);
    expect(createPresenceStore(freshDb(file)).deviceId(newId)).toBe(id);
    expect(made).toBe(1);
  });
});

describe('the presence store: the arrival bursts’ counts', () => {
  it('keeps farm ids with the last hour’s times and a bare day count, per person, forgets them with the tracker, and reads anything else as none', () => {
    const db = freshDb();
    const store = createPresenceStore(db);
    const ana = store.forOwner(ANA);
    const log = { recent: { a: [T0, T0 + 60_000] }, day: { since: T0, count: 2 } };
    expect(ana.bursts()).toEqual({ recent: {}, day: null });
    ana.saveBursts(log);
    expect(ana.bursts()).toEqual(log);
    expect(store.forOwner(BETO).bursts()).toEqual({ recent: {}, day: null });

    const rows = db
      .execute("SELECT key, value FROM onsite_kv WHERE key LIKE 'presence_bursts:%'")
      .rows.map(row => `${String(row.key)}=${String(row.value)}`);
    expect(rows).toEqual([`presence_bursts:${ANA}=${JSON.stringify(log)}`]);

    for (const unreadable of ['{"a":[1]}', '{"recent":{"a":["x"]},"day":null}', '{"recent":{},"day":{"since":"x","count":1}}']) {
      db.execute('UPDATE onsite_kv SET value = ? WHERE key = ?', [unreadable, `presence_bursts:${ANA}`]);
      expect(ana.bursts()).toEqual({ recent: {}, day: null });
    }

    ana.saveBursts(log);
    ana.forgetTracker();
    expect(ana.bursts()).toEqual({ recent: {}, day: null });
  });
});
