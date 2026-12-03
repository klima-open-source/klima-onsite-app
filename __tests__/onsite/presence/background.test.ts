/**
 * @jest-environment node
 *
 * A geofence transition with the app closed: the reading the system handed
 * over is judged like one taken on screen, the facts are queued, the
 * geofences follow, one pass tries to send — and nothing happens without the
 * person, their «yes», a catalog, or with the terms pause. Real `onsite.db`
 * (node:sqlite) and tracker; the platform and the server pass are stand-ins.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import path from 'path';
import * as Keychain from 'react-native-keychain';
import { PresenceKind } from '~/features/presence/types';
import { UserRole } from '~/types/user';
import { OnsiteStorageKey } from '../../../src/onsite/auth/profile-cache';
import { SESSION_KEYCHAIN_SERVICE } from '../../../src/onsite/auth/session-store';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import {
  BACKGROUND_TASK_DEADLINE_MS,
  createTransitionHandler,
  handlePresenceTransition,
} from '../../../src/onsite/presence/background';
import type { TransitionDeps } from '../../../src/onsite/presence/background';
import { GeofenceWatch } from '../../../src/platform/geofences';
import {
  createPresenceStore,
  PresenceConsent,
} from '../../../src/onsite/presence/presence-store';
import type { PresenceStore } from '../../../src/onsite/presence/presence-store';
import type { PresenceSyncOutcome } from '../../../src/onsite/presence/presence-sync';
import { BURST_BACKGROUND_FIRST_FIX_TIMEOUT_MS } from '../../../src/onsite/presence/burst';
import { GEOFENCE_LOITERING_MS } from '../../../src/onsite/presence/platform-geofences';
import {
  ARRIVAL_DWELL_MS,
  FarmPhase,
} from '../../../src/onsite/presence/tracker';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

const mockClearGeofences = jest.fn(async () => true);
const mockReplaceGeofences = jest.fn(async (): Promise<number | null> => 1);
jest.mock('../../../src/platform/geofences', () => ({
  ...jest.requireActual('../../../src/platform/geofences'),
  geofencesAvailable: () => true,
  currentWatchEpoch: async () => 1,
  clearGeofences: () => mockClearGeofences(),
  replaceGeofences: (...args: unknown[]) => mockReplaceGeofences(...args),
}));

let mockDb: SqlDb | null = null;
jest.mock('../../../src/onsite/outbox/db', () => ({
  ...jest.requireActual('../../../src/onsite/outbox/db'),
  openOnsiteDb: () => {
    if (!mockDb) throw new Error('no database for this test');
    return mockDb;
  },
}));

const T0 = Date.parse('2026-12-02T14:00:00.000Z');
const FARM_POINT = { latitude: 9.24, longitude: -74.75 };

const QUIET: PresenceSyncOutcome = {
  ownerId: 'tec',
  skipped: null,
  upload: { sent: 0, dropped: 0, stoppedBy: null, noTerms: false },
  forbidden: false,
  retryLater: false,
  noTerms: false,
};

function reading(at: number, point = FARM_POINT) {
  return { ...point, accuracyM: 12, at };
}

interface Harness {
  handle: (payload: unknown) => Promise<void>;
  db: SqlDb;
  store: PresenceStore;
  /** The burst's requests: each answers with what `readings` gives next, or nothing fresh. */
  read: jest.Mock;
  canWatch: jest.Mock;
  setHeld(held: boolean): void;
  owner: jest.Mock;
  opened: jest.Mock;
  replace: jest.Mock;
  clear: jest.Mock;
  sync: jest.Mock;
  setNow(at: number): void;
}

function harness(
  options: { consent?: PresenceConsent | null; catalog?: boolean } = {},
): Harness {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  const store = createPresenceStore(db);
  const tec = store.forOwner('tec');
  if (options.catalog !== false) {
    tec.replaceCatalog(
      [{ id: 'a', code: '0054', site: FARM_POINT, radiusM: 300 }],
      '"v1"',
      T0,
    );
  }
  const consent =
    options.consent === undefined ? PresenceConsent.ACCEPTED : options.consent;
  if (consent) tec.saveConsent(consent);
  let now = T0 + 60_000;
  const owner = jest.fn(async () => 'tec');
  const opened = jest.fn(() => store);
  const replace = jest.fn(async (): Promise<number | null> => 1);
  const clear = jest.fn(async () => true);
  const sync = jest.fn(async (): Promise<PresenceSyncOutcome> => QUIET);
  const read = jest.fn(async (): Promise<unknown> => null);
  const canWatch = jest.fn(async () => true);
  let held = false;
  let n = 0;
  const deps: TransitionDeps = {
    owner,
    open: opened,
    geofences: { slots: 90, replace, clear, canWatch, epoch: async () => 1 },
    sync,
    read: read as TransitionDeps['read'],
    clock: async () => ({
      anchor: { wallMs: now, elapsedMs: 9_000_000 },
      bootCount: 4,
      autoTime: true,
    }),
    held: () => held,
    newId: () => `e${(n += 1)}`,
    now: () => now,
  };
  return {
    handle: createTransitionHandler(deps),
    db,
    store,
    read,
    canWatch,
    setHeld: next => {
      held = next;
    },
    owner,
    opened,
    replace,
    clear,
    sync,
    setNow: at => {
      now = at;
    },
  };
}

beforeEach(() => {
  mockLogError.mockClear();
  mockClearGeofences.mockClear();
  mockReplaceGeofences.mockClear();
});

describe('a transition with the app closed', () => {
  it('an arrival and the system’s dwell two minutes later make an entry, and the farm is then watched for the departure', async () => {
    const h = harness();
    await h.handle(reading(T0 + 60_000));
    expect(h.store.forOwner('tec').tracker().farms.a).toMatchObject({
      phase: FarmPhase.ARRIVING,
      since: { at: T0 + 60_000 },
    });
    expect(h.replace).toHaveBeenLastCalledWith([
      expect.objectContaining({
        id: 'arrival:a',
        watch: GeofenceWatch.ARRIVAL,
        radiusM: 300,
      }),
    ]);

    h.setNow(T0 + 60_000 + ARRIVAL_DWELL_MS);
    await h.handle(reading(T0 + 60_000 + ARRIVAL_DWELL_MS));

    expect(
      h.store
        .forOwner('tec')
        .pending(10)
        .map(event => [event.kind, event.occurredAt]),
    ).toEqual([[PresenceKind.ARRIVAL, new Date(T0 + 60_000).toISOString()]]);
    expect(h.replace).toHaveBeenLastCalledWith([
      expect.objectContaining({
        id: 'inner:a',
        watch: GeofenceWatch.INNER,
        radiusM: 300,
      }),
      expect.objectContaining({
        id: 'outer:a',
        watch: GeofenceWatch.OUTER,
        radiusM: 1050,
      }),
    ]);
    // Seen by that reading and registered: the farm is watched under the epoch the plan answered.
    expect(h.store.forOwner('tec').tracker().farms.a?.watchEpoch).toBe(1);
    expect(h.sync).toHaveBeenCalledWith('tec');
  });

  it('a plan the module answers with no epoch (a transition delivered while it ran) confirms nothing: the farm is not watched', async () => {
    const h = harness();
    h.replace.mockResolvedValue(null);
    await h.handle({ ...reading(T0 + 60_000), watchEpoch: 1 });
    h.setNow(T0 + 60_000 + ARRIVAL_DWELL_MS);
    await h.handle({
      ...reading(T0 + 60_000 + ARRIVAL_DWELL_MS),
      watchEpoch: 1,
    });
    expect(h.store.forOwner('tec').tracker().farms.a).toMatchObject({
      phase: FarmPhase.INSIDE,
      watchEpoch: null,
    });
  });

  it('the inner circle’s exit under the unbroken watch is the departure, dated then, with that reading’s signals', async () => {
    const h = harness();
    await h.handle({
      ...reading(T0 + 60_000),
      transition: 'enter',
      circleIds: ['arrival:a'],
      watchEpoch: 1,
    });
    h.setNow(T0 + 60_000 + ARRIVAL_DWELL_MS);
    await h.handle({
      ...reading(T0 + 60_000 + ARRIVAL_DWELL_MS),
      transition: 'dwell',
      circleIds: ['arrival:a'],
      watchEpoch: 1,
    });
    const exitAt = T0 + 5 * 60 * 60_000;
    h.setNow(exitAt);
    await h.handle({
      ...reading(exitAt, { latitude: 9.2428, longitude: -74.75 }),
      transition: 'exit',
      circleIds: ['inner:a'],
      watchEpoch: 1,
      mocked: true,
      elapsedMs: 9_000_000,
      bootCount: 4,
      autoTime: false,
    });
    // Waiting out the flap window: nothing is queued (nothing to send) until it is settled.
    expect(
      h.store
        .forOwner('tec')
        .pending(10)
        .map(fact => fact.kind),
    ).toEqual([PresenceKind.ARRIVAL]);
    h.setNow(exitAt + 20 * 60_000);
    await h.handle({
      ...reading(exitAt + 20 * 60_000, { latitude: 9.3, longitude: -74.75 }),
      transition: 'exit',
      circleIds: ['outer:a'],
      watchEpoch: 1,
    });
    const facts = h.store.forOwner('tec').pending(10);
    expect(
      facts.map(fact => [fact.kind, fact.occurredAt, fact.exitObserved]),
    ).toEqual([
      [PresenceKind.ARRIVAL, new Date(T0 + 60_000).toISOString(), null],
      [PresenceKind.DEPARTURE, new Date(exitAt).toISOString(), true],
    ]);
    expect(facts[1]).toMatchObject({
      radiusM: 300,
      mocked: true,
      elapsedMs: 9_000_000,
      bootCount: 4,
      autoTime: false,
    });
  });

  it('the initial EXIT of a re-registration (a new epoch) is no departure time: the stay ends when last seen', async () => {
    const h = harness();
    await h.handle({ ...reading(T0 + 60_000), watchEpoch: 1 });
    h.setNow(T0 + 60_000 + ARRIVAL_DWELL_MS);
    await h.handle({
      ...reading(T0 + 60_000 + ARRIVAL_DWELL_MS),
      watchEpoch: 1,
    });
    const bootedAt = T0 + 13 * 60 * 60_000;
    h.setNow(bootedAt);
    await h.handle({
      ...reading(bootedAt, { latitude: 9.3, longitude: -74.75 }),
      transition: 'exit',
      circleIds: ['outer:a'],
      watchEpoch: 2,
    });
    expect(
      h.store
        .forOwner('tec')
        .pending(10)
        .map(fact => [fact.kind, fact.occurredAt, fact.exitObserved]),
    ).toEqual([
      [PresenceKind.ARRIVAL, new Date(T0 + 60_000).toISOString(), null],
      [
        PresenceKind.DEPARTURE,
        new Date(T0 + 60_000 + ARRIVAL_DWELL_MS).toISOString(),
        false,
      ],
    ]);
  });

  it('a new process (a force-stop, an OEM kill, a reboot the app never saw) hands no epoch: its inner exit is no departure time', async () => {
    const h = harness();
    await h.handle({ ...reading(T0 + 60_000), watchEpoch: 1 });
    h.setNow(T0 + 60_000 + ARRIVAL_DWELL_MS);
    await h.handle({
      ...reading(T0 + 60_000 + ARRIVAL_DWELL_MS),
      watchEpoch: 1,
    });
    const later = T0 + 3 * 60 * 60_000;
    h.setNow(later);
    // The receiver of a process that has not registered the circles itself puts no `watchEpoch`.
    await h.handle({
      ...reading(later, { latitude: 9.3, longitude: -74.75 }),
      transition: 'exit',
      circleIds: ['inner:a'],
    });
    expect(
      h.store
        .forOwner('tec')
        .pending(10)
        .map(fact => [fact.kind, fact.occurredAt, fact.exitObserved]),
    ).toEqual([
      [PresenceKind.ARRIVAL, new Date(T0 + 60_000).toISOString(), null],
      [
        PresenceKind.DEPARTURE,
        new Date(T0 + 60_000 + ARRIVAL_DWELL_MS).toISOString(),
        false,
      ],
    ]);
  });

  it('the system’s exit of an arrival circle cancels the arrival', async () => {
    const h = harness();
    await h.handle({
      ...reading(T0 + 60_000),
      transition: 'enter',
      circleIds: ['arrival:a'],
      watchEpoch: 1,
    });
    h.setNow(T0 + 2 * 60_000);
    await h.handle({
      ...reading(T0 + 2 * 60_000),
      transition: 'exit',
      circleIds: ['arrival:a'],
      watchEpoch: 1,
    });
    expect(h.store.forOwner('tec').tracker().farms).toEqual({});
  });

  it('with the system watching, hours of silence inside are still inside', async () => {
    const h = harness();
    await h.handle({ ...reading(T0 + 60_000), watchEpoch: 1 });
    h.setNow(T0 + 60_000 + ARRIVAL_DWELL_MS);
    await h.handle({
      ...reading(T0 + 60_000 + ARRIVAL_DWELL_MS),
      watchEpoch: 1,
    });
    const later = T0 + 8 * 60 * 60_000;
    h.setNow(later);
    await h.handle({
      ...reading(later),
      transition: 'enter',
      circleIds: ['inner:a'],
      watchEpoch: 1,
    });
    expect(
      h.store
        .forOwner('tec')
        .pending(10)
        .map(fact => fact.kind),
    ).toEqual([PresenceKind.ARRIVAL]);
  });

  it('something that is not a reading changes nothing and asks for nobody', async () => {
    const h = harness();
    for (const payload of [
      null,
      'x',
      {},
      { latitude: 9, longitude: -74 },
      { ...reading(T0), at: 'ayer' },
    ]) {
      await h.handle(payload);
    }
    expect(h.owner).not.toHaveBeenCalled();
    expect(h.opened).not.toHaveBeenCalled();
  });

  it('without the person: the geofences go, and nothing is opened', async () => {
    const h = harness();
    h.owner.mockResolvedValue(null);
    await h.handle(reading(T0));
    expect(h.clear).toHaveBeenCalledTimes(1);
    expect(h.opened).not.toHaveBeenCalled();
  });

  it('without the person’s «yes», with the terms pause or without a catalog: the geofences go, nothing is kept', async () => {
    const cases: Array<[string, Harness]> = [
      ['not answered', harness({ consent: null })],
      ['«Ahora no»', harness({ consent: PresenceConsent.DECLINED })],
      ['no catalog', harness({ catalog: false })],
    ];
    const paused = harness();
    paused.store.forOwner('tec').pause(T0);
    cases.push(['paused', paused]);
    for (const [name, h] of cases) {
      await h.handle(reading(T0 + 60_000));
      expect([name, h.clear.mock.calls.length]).toEqual([name, 1]);
      expect([name, h.store.forOwner('tec').tracker().lastFixAt]).toEqual([
        name,
        null,
      ]);
      expect(h.sync).not.toHaveBeenCalled();
    }
  });

  it('terms not accepted: the record pauses and its geofences go; a refused account loses them too', async () => {
    const terms = harness();
    terms.sync.mockResolvedValue({ ...QUIET, noTerms: true });
    await terms.handle(reading(T0 + 60_000));
    expect(terms.store.forOwner('tec').pausedAt()).toBe(T0 + 60_000);
    expect(terms.clear).toHaveBeenCalled();

    const refused = harness();
    refused.sync.mockResolvedValue({ ...QUIET, forbidden: true });
    await refused.handle(reading(T0 + 60_000));
    expect(refused.clear).toHaveBeenCalled();
  });

  it('a reading dated after it arrived is dated when it arrived', async () => {
    const h = harness();
    await h.handle(reading(T0 + 10 * 60_000));
    expect(h.store.forOwner('tec').tracker().lastFixAt).toBe(T0 + 60_000);
  });

  it('never outlives its deadline, whatever it waits for', async () => {
    jest.useFakeTimers();
    try {
      const h = harness();
      h.sync.mockImplementation(() => new Promise(() => undefined));
      let done = false;
      const running = h.handle(reading(T0 + 60_000)).then(() => {
        done = true;
      });
      await jest.advanceTimersByTimeAsync(BACKGROUND_TASK_DEADLINE_MS - 1);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await running;
      expect(done).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a failure is logged without the reading, and never thrown', async () => {
    const h = harness();
    h.opened.mockImplementation(() => {
      throw new Error('disco lleno');
    });
    await expect(h.handle(reading(T0 + 60_000))).resolves.toBeUndefined();
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockLogError.mock.calls)).not.toMatch(/9\.24|74\.75/);
  });
});

describe('the real task: who it is for, from what the phone keeps', () => {
  function token(sub: string): string {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'HS256' })}.${part({ sub })}.sig`;
  }

  async function keep(role: UserRole, sub: string): Promise<void> {
    await AsyncStorage.setItem(
      OnsiteStorageKey.PROFILE,
      JSON.stringify({
        user: {
          id: 'tec',
          email: 'tec@example.com',
          role,
          created_at: 'x',
          updated_at: 'x',
        },
        client: { reportScreen: false, minVersion: null },
        savedAt: '2026-12-01T12:00:00.000Z',
      }),
    );
    await Keychain.setGenericPassword(
      'session',
      JSON.stringify({ accessToken: token(sub), refreshToken: 'r' }),
      { service: SESSION_KEYCHAIN_SERVICE },
    );
  }

  // Offline: the real task's pass is skipped, so no request leaves the test.
  const netInfo = jest.requireMock<{ __setConnected(value: boolean): void }>(
    '@react-native-community/netinfo',
  );
  afterEach(() => netInfo.__setConnected(true));

  beforeEach(async () => {
    netInfo.__setConnected(false);
    await AsyncStorage.clear();
    await Keychain.resetGenericPassword({ service: SESSION_KEYCHAIN_SERVICE });
    const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
    migrateOnsiteDb(db);
    mockDb = db;
  });

  it('nobody kept: the geofences go', async () => {
    await handlePresenceTransition(reading(T0));
    expect(mockClearGeofences).toHaveBeenCalledTimes(1);
  });

  it('a sign-out mark, a session of someone else, or a role not in the record: the geofences go', async () => {
    await keep(UserRole.OM_TECHNICIAN, 'tec');
    await AsyncStorage.setItem(OnsiteStorageKey.SIGNED_OUT, '1');
    await handlePresenceTransition(reading(T0));
    await AsyncStorage.removeItem(OnsiteStorageKey.SIGNED_OUT);
    await keep(UserRole.OM_TECHNICIAN, 'otra-persona');
    await handlePresenceTransition(reading(T0));
    await keep(UserRole.RESIDENT, 'tec');
    await handlePresenceTransition(reading(T0));
    expect(mockClearGeofences).toHaveBeenCalledTimes(3);
  });

  it('the technician kept, who said yes: the reading is judged', async () => {
    await keep(UserRole.OM_TECHNICIAN, 'tec');
    const store = createPresenceStore(mockDb as SqlDb).forOwner('tec');
    store.saveConsent(PresenceConsent.ACCEPTED);
    store.replaceCatalog(
      [{ id: 'a', code: '0054', site: FARM_POINT, radiusM: 300 }],
      null,
      Date.now(),
    );
    await handlePresenceTransition(reading(Date.now()));
    expect(store.tracker().farms.a?.phase).toBe(FarmPhase.ARRIVING);
    expect(mockReplaceGeofences).toHaveBeenCalledWith(
      [expect.objectContaining({ farmId: 'a', watch: GeofenceWatch.ARRIVAL })],
      GEOFENCE_LOITERING_MS,
    );
  });
});

describe('the arrival burst, after the system says the phone came to a farm', () => {
  /** Inside farm a's radius, sharp, at a point that is nobody's farm: it must never be kept anywhere. */
  const BURST_POINT = { latitude: 9.2400123, longitude: -74.7500456 };
  /** On farm a, but a network fix: too vague to say it is inside. */
  const vague = (at: number) => ({ ...FARM_POINT, accuracyM: 400, at });
  const enter = (at: number) => ({ ...vague(at), transition: 'enter', circleIds: ['arrival:a'] });
  const dwell = (at: number) => ({ ...vague(at), transition: 'dwell', circleIds: ['arrival:a'] });
  const sharpReading = (at: number) => ({ ...BURST_POINT, accuracyM: 8, at, mocked: false });
  const vagueReading = (at: number) => ({ ...FARM_POINT, accuracyM: 350, at, mocked: false });

  function everythingKept(h: Harness): string {
    const kv = h.db.execute('SELECT key, value FROM onsite_kv').rows;
    const facts = h.db.execute('SELECT * FROM presence_events').rows;
    return JSON.stringify({ kv, facts, replaced: h.replace.mock.calls });
  }

  it('ENTER with a vague reading: a fresh precise one starts the arrival; the DWELL’s burst confirms it, dated at the first sighting', async () => {
    const h = harness();
    /** A reading that lands at `at`: the clock has moved on to it. */
    const lands = (make: (at: number) => unknown, at: number) => async () => {
      h.setNow(at);
      return make(at);
    };
    h.read
      .mockImplementationOnce(lands(vagueReading, T0 + 63_000))
      .mockImplementationOnce(lands(sharpReading, T0 + 65_000));
    await h.handle(enter(T0 + 60_000));
    expect(h.read).toHaveBeenCalledTimes(2);
    // In the background the first request waits less: a throttled one must not eat the job's time for the sync.
    expect(h.read.mock.calls[0][0]).toMatchObject({
      maximumAgeMs: 0,
      timeoutMs: BURST_BACKGROUND_FIRST_FIX_TIMEOUT_MS,
    });
    expect(h.store.forOwner('tec').tracker().farms.a).toMatchObject({
      phase: FarmPhase.ARRIVING,
      since: { at: T0 + 65_000, signals: { mocked: false, bootCount: 4, autoTime: true } },
    });

    const dwellAt = T0 + 65_000 + ARRIVAL_DWELL_MS;
    h.setNow(dwellAt);
    h.read.mockImplementationOnce(lands(sharpReading, dwellAt + 2_000));
    await h.handle(dwell(dwellAt));
    expect(
      h.store.forOwner('tec').pending(10).map(fact => [fact.kind, fact.occurredAt]),
    ).toEqual([[PresenceKind.ARRIVAL, new Date(T0 + 65_000).toISOString()]]);
    // Registered right after that sighting: watched from it.
    expect(h.store.forOwner('tec').tracker().farms.a?.watchEpoch).toBe(1);

    // The readings were judged and dropped: no coordinate of them anywhere — kept, or handed to the system.
    const kept = everythingKept(h);
    expect(kept).not.toContain('9.2400123');
    expect(kept).not.toContain('74.7500456');
    const stored = JSON.stringify({
      kv: h.db.execute('SELECT key, value FROM onsite_kv').rows,
      facts: h.db.execute('SELECT * FROM presence_events').rows,
    });
    expect(stored).not.toMatch(/latitude|longitude|accuracy/);
    // The system gets the farm's own point only.
    const circles = h.replace.mock.calls.flatMap(call => call[0] as Array<{ latitude: number; longitude: number }>);
    expect(circles.map(circle => [circle.latitude, circle.longitude])).toEqual(
      circles.map(() => [FARM_POINT.latitude, FARM_POINT.longitude]),
    );
  });

  describe('with the system’s own timing: the DWELL comes a loitering delay after the ENTER, not after the burst’s sighting', () => {
    const ENTER_AT = T0 + 60_000;
    const SIGHTED_AT = ENTER_AT + 5_000;
    const arrivals = (h: Harness) =>
      h.store.forOwner('tec').pending(10).map(fact => [fact.kind, fact.occurredAt]);

    async function run(loiterMs: number, dwellReading: 'sharp' | 'vague') {
      const h = harness();
      const lands = (make: (at: number) => unknown, at: number) => async () => {
        h.setNow(at);
        return make(at);
      };
      h.read.mockImplementationOnce(lands(sharpReading, SIGHTED_AT));
      await h.handle(enter(ENTER_AT));
      const dwellAt = ENTER_AT + loiterMs;
      h.setNow(dwellAt);
      if (dwellReading === 'sharp') {
        await h.handle({ ...sharpReading(dwellAt), transition: 'dwell', circleIds: ['arrival:a'] });
      } else {
        h.read.mockImplementationOnce(lands(sharpReading, dwellAt + 4_000));
        await h.handle(dwell(dwellAt));
      }
      return h;
    }

    it.each(['sharp', 'vague'] as const)(
      'a DWELL a minute later than the dwell, %s: the arrival is confirmed, dated at the burst’s first sighting',
      async dwellReading => {
        const h = await run(GEOFENCE_LOITERING_MS, dwellReading);
        expect(arrivals(h)).toEqual([[PresenceKind.ARRIVAL, new Date(SIGHTED_AT).toISOString()]]);
      },
    );

    it('the burst stops at the sighting of the ENTER: one request, it does not try to confirm by itself', async () => {
      const h = harness();
      h.read.mockImplementationOnce(async () => {
        h.setNow(SIGHTED_AT);
        return sharpReading(SIGHTED_AT);
      });
      await h.handle(enter(ENTER_AT));
      expect(h.read).toHaveBeenCalledTimes(1);
      expect(arrivals(h)).toEqual([]);
      expect(h.store.forOwner('tec').tracker().farms.a?.phase).toBe(FarmPhase.ARRIVING);
    });

    it('control: a DWELL at the old delay lands under the dwell and confirms nothing', async () => {
      const h = await run(ARRIVAL_DWELL_MS, 'sharp');
      expect(arrivals(h)).toEqual([]);
    });
  });

  it('nothing fresh in time: one request, and the transition’s own reading is all there is', async () => {
    const h = harness();
    await h.handle(enter(T0 + 60_000));
    expect(h.read).toHaveBeenCalledTimes(1);
    expect(h.store.forOwner('tec').tracker().farms).toEqual({});
  });

  it.each([
    ['an EXIT', { ...vague(T0 + 60_000), transition: 'exit', circleIds: ['arrival:a'] }],
    ['an ENTER whose own reading is a sighting', { ...reading(T0 + 60_000), transition: 'enter', circleIds: ['arrival:a'] }],
    ['no transition at all', vague(T0 + 60_000)],
  ])('%s: no burst', async (_, payload) => {
    const h = harness();
    await h.handle(payload);
    expect(h.read).not.toHaveBeenCalled();
  });

  it('no burst without the precise «all the time», during a capture, without the «sí», or without the person', async () => {
    const noPermission = harness();
    noPermission.canWatch.mockResolvedValue(false);
    await noPermission.handle(enter(T0 + 60_000));
    expect(noPermission.read).not.toHaveBeenCalled();

    const capturing = harness();
    capturing.setHeld(true);
    await capturing.handle(enter(T0 + 60_000));
    expect(capturing.read).not.toHaveBeenCalled();

    const declined = harness({ consent: PresenceConsent.DECLINED });
    await declined.handle(enter(T0 + 60_000));
    expect(declined.read).not.toHaveBeenCalled();

    const nobody = harness();
    nobody.owner.mockResolvedValue(null);
    await nobody.handle(enter(T0 + 60_000));
    expect(nobody.read).not.toHaveBeenCalled();
    expect(nobody.opened).not.toHaveBeenCalled();
  });

  it('an edge crossed again and again: at most the hourly bursts for that farm', async () => {
    const h = harness();
    for (let i = 0; i < 6; i += 1) {
      const at = T0 + 60_000 + i * 5 * 60_000;
      h.setNow(at);
      await h.handle(enter(at));
    }
    expect(h.read).toHaveBeenCalledTimes(3);
  });
});

describe('the background task sends under the same owner rule as the app', () => {
  const { createOnsiteApi } = jest.requireActual<
    typeof import('../../../src/onsite/net/api')
  >('../../../src/onsite/net/api');
  const { backgroundTokens } = jest.requireActual<
    typeof import('../../../src/onsite/presence/background')
  >('../../../src/onsite/presence/background');

  function jwt(sub: string): string {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'HS256' })}.${part({
      sub,
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.sig`;
  }
  const sent = jest.fn();
  const api = (tokenSub: string, accountId: string | null) =>
    createOnsiteApi({
      baseUrl: 'https://onsite.test',
      fetchImpl: (async (...args: unknown[]) => {
        sent(...args);
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as unknown as typeof fetch,
      tokens: backgroundTokens(
        { read: async () => ({ accessToken: jwt(tokenSub) }) },
        accountId,
        'persona-1',
      ),
    });
  beforeEach(() => sent.mockClear());

  it('a device account with a person id: the request goes out as the person, with the account’s token', async () => {
    await api('cuenta-1', 'cuenta-1').request('/api/presence', {
      timeoutMs: 1000,
      sentAs: 'persona-1',
    });
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('as the raw account id, or with a token that is not the kept account’s, nothing leaves', async () => {
    await expect(
      api('cuenta-1', 'cuenta-1').request('/api/presence', {
        timeoutMs: 1000,
        sentAs: 'cuenta-1',
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      api('otra-cuenta', 'cuenta-1').request('/api/presence', {
        timeoutMs: 1000,
        sentAs: 'persona-1',
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(sent).not.toHaveBeenCalled();
  });

  it('an email account is its own owner: no translation', async () => {
    await api('ana', null).request('/api/presence', {
      timeoutMs: 1000,
      sentAs: 'ana',
    });
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
