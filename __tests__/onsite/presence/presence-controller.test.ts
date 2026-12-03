/**
 * @jest-environment node
 *
 * The farm-entry record in the foreground: «Antes de empezar» once per
 * person, the permission only after it, one reading at start and resume and
 * at most every few minutes on screen, and nothing at all for a phone without
 * a person, a «no», or a denied permission. Real `onsite.db` (node:sqlite) and
 * real tracker; the position, the server pass and the platform are stand-ins.
 */
import { PresenceKind } from '~/features/presence/types';
import path from 'path';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import { RETRY_FIRST_MS } from '../../../src/onsite/outbox/outbox-controller';
import { CATALOG_MAX_AGE_MS } from '../../../src/onsite/presence/catalog';
import {
  createPresenceController,
  PRESENCE_FIX_EVERY_MS,
  PRESENCE_RESUME_GAP_MS,
  PRESENCE_FORBIDDEN_RETRY_MS,
  PresenceChoice,
  PresenceIntroStep,
} from '../../../src/onsite/presence/presence-controller';
import type {
  PresenceController,
  PresenceControllerDeps,
  PresenceLocation,
} from '../../../src/onsite/presence/presence-controller';
import {
  createPresenceStore,
  PresenceConsent,
} from '../../../src/onsite/presence/presence-store';
import type { PresenceStore } from '../../../src/onsite/presence/presence-store';
import { createPresenceSync } from '../../../src/onsite/presence/presence-sync';
import type {
  PresenceSync,
  PresenceSyncOutcome,
} from '../../../src/onsite/presence/presence-sync';
import type { OnsiteApi, OnsiteResponse } from '../../../src/onsite/net/api';
import { CATALOG_REFRESH_AFTER_MS } from '../../../src/onsite/presence/catalog';
import {
  ARRIVAL_DWELL_MS,
  FarmPhase,
} from '../../../src/onsite/presence/tracker';
import type { Fix } from '../../../src/onsite/presence/tracker';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

const T0 = Date.parse('2026-12-02T14:00:00.000Z');
const FARM_POINT = { latitude: 9.5, longitude: -74.5 };
const FAR_AWAY = { latitude: 9.6, longitude: -74.5 };

const CLOCK = {
  anchor: { wallMs: T0 + 60_000, elapsedMs: 5_000_000 },
  bootCount: 3,
  autoTime: true,
};

const QUIET: PresenceSyncOutcome = {
  ownerId: 'ana',
  skipped: null,
  upload: { sent: 0, dropped: 0, stoppedBy: null, noTerms: false },
  forbidden: false,
  retryLater: false,
  noTerms: false,
};

interface Harness {
  controller: PresenceController;
  store: PresenceStore;
  opened: jest.Mock;
  location: {
    granted: jest.Mock;
    ask: jest.Mock;
    fix: jest.Mock;
  };
  sync: jest.Mock;
  setOwner(owner: string | null): void;
  setActive(active: boolean): void;
  /** Lets every pending promise and timer up to now run. */
  settle(): Promise<void>;
}

function harness(
  overrides: Partial<PresenceControllerDeps> = {},
  options: { owner?: string | null; catalog?: boolean } = {},
): Harness {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  const store = createPresenceStore(db);
  if (options.catalog !== false) {
    for (const owner of ['ana', 'beto']) {
      store
        .forOwner(owner)
        .replaceCatalog(
          [{ id: 'a', code: '0054', site: FARM_POINT, radiusM: 300 }],
          '"v1"',
          T0,
        );
    }
  }
  let owner: string | null = options.owner === undefined ? 'ana' : options.owner;
  let active = true;
  const opened = jest.fn(() => store);
  const reading = (point: { latitude: number; longitude: number }) => ({
    ...point,
    accuracyM: 10,
    at: Date.now(),
    mocked: false,
  });
  const location = {
    granted: jest.fn(async () => true),
    ask: jest.fn(async () => true),
    fix: jest.fn(async () => reading(FARM_POINT)),
  };
  const sync = jest.fn(async (): Promise<PresenceSyncOutcome> => QUIET);
  const controller = createPresenceController({
    open: opened,
    sync,
    location: location as PresenceLocation,
    clock: async () => CLOCK,
    ownerId: () => owner,
    isActive: () => active,
    newId: (() => {
      let n = 0;
      return () => `id-${(n += 1)}`;
    })(),
    random: () => 0.5,
    ...overrides,
  });
  return {
    controller,
    store,
    opened,
    location,
    sync,
    setOwner: next => {
      owner = next;
    },
    setActive: next => {
      active = next;
    },
    settle: () => jest.advanceTimersByTimeAsync(0),
  };
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 + 60_000 });
  mockLogError.mockClear();
});
afterEach(() => jest.useRealTimers());

describe('«Antes de empezar»', () => {
  it('a person who has not answered sees it; nothing is read or asked meanwhile', async () => {
    const h = harness();
    h.controller.sessionChanged();
    await h.settle();

    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.location.ask).not.toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();
  });

  it('«ENTENDIDO, CONTINUAR» keeps the answer, then asks the system, then reads once', async () => {
    const h = harness();
    h.controller.sessionChanged();
    const order: string[] = [];
    h.location.ask.mockImplementation(async () => {
      order.push(
        `ask (consent ${h.store.forOwner('ana').consent()}, step ${h.controller.snapshot().step})`,
      );
      return true;
    });

    await h.controller.accept();
    await h.settle();

    expect(order).toEqual(['ask (consent accepted, step none)']);
    expect(h.location.fix).toHaveBeenCalledTimes(1);
    expect(h.store.forOwner('ana').tracker().farms.a).toMatchObject({
      phase: FarmPhase.ARRIVING,
      since: { at: T0 + 60_000 },
    });
  });

  it('a denied permission after «continuar» reads nothing and asks no more', async () => {
    const h = harness();
    h.controller.sessionChanged();
    h.location.ask.mockResolvedValue(false);
    h.location.granted.mockResolvedValue(false);

    await h.controller.accept();
    await h.settle();
    h.controller.setActive(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 3);

    expect(h.location.ask).toHaveBeenCalledTimes(1);
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
  });

  it('«Ahora no» is kept: not shown again, nothing asked, nothing read — also after a restart', async () => {
    const h = harness();
    h.controller.sessionChanged();
    h.controller.decline();
    await h.settle();
    h.controller.setActive(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 3);

    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.DECLINED);
    expect(h.location.ask).not.toHaveBeenCalled();
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();

    const again = createPresenceController({
      open: () => h.store,
      sync: h.sync,
      location: h.location as PresenceLocation,
      clock: async () => CLOCK,
      ownerId: () => 'ana',
      isActive: () => true,
      newId: () => 'x',
    });
    again.sessionChanged();
    expect(again.snapshot().step).toBe(PresenceIntroStep.NONE);
  });

  it('is per person: another person on the same phone is asked their own', async () => {
    const h = harness();
    h.controller.sessionChanged();
    await h.controller.accept();
    h.setOwner(null);
    h.controller.sessionChanged();
    h.setOwner('beto');
    h.controller.sessionChanged();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
  });

  it('tells its listeners when it changes', async () => {
    const h = harness();
    const heard = jest.fn();
    h.controller.subscribe(heard);
    h.controller.sessionChanged();
    h.controller.decline();
    expect(heard).toHaveBeenCalled();
    const calls = heard.mock.calls.length;
    h.controller.decline();
    expect(heard.mock.calls.length).toBe(calls);
  });
});

describe('a phone without a person', () => {
  it('opens nothing, asks nothing, reads nothing, shows nothing', async () => {
    const h = harness({}, { owner: null });
    h.controller.sessionChanged();
    h.controller.setActive(true);
    h.controller.networkBack();
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 3);

    expect(h.opened).not.toHaveBeenCalled();
    expect(h.sync).not.toHaveBeenCalled();
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
    await h.controller.accept();
    h.controller.decline();
    expect(h.opened).not.toHaveBeenCalled();
  });
});

describe('readings in the foreground', () => {
  async function accepted(h: Harness): Promise<void> {
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
  }

  it('one reading when the app starts with the person, checked (never asked) first', async () => {
    const h = harness();
    await accepted(h);
    expect(h.location.granted).toHaveBeenCalled();
    expect(h.location.ask).not.toHaveBeenCalled();
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });

  it('at most one reading every few minutes while on screen, none in the background', async () => {
    const h = harness();
    await accepted(h);
    h.controller.setActive(true);
    await h.settle();
    // The resume right after the start takes none.
    expect(h.location.fix).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    expect(h.location.fix).toHaveBeenCalledTimes(2);

    h.setActive(false);
    h.controller.setActive(false);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 5);
    expect(h.location.fix).toHaveBeenCalledTimes(2);

    // Back on screen past the gap: one reading at once.
    h.setActive(true);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(3);
  });

  it('a resume soon after the last reading takes none', async () => {
    const h = harness();
    await accepted(h);
    h.controller.setActive(false);
    await jest.advanceTimersByTimeAsync(PRESENCE_RESUME_GAP_MS - 1_000);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });

  it('readings on the farm become an entry, queued and sent', async () => {
    const h = harness();
    await accepted(h);
    expect(h.sync).toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(ARRIVAL_DWELL_MS);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    // Two readings two minutes apart: the dwell is met only if the gap is long enough.
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    const pending = h.store.forOwner('ana').pending(10);
    expect(pending.map(event => event.kind)).toEqual([PresenceKind.ARRIVAL]);
    expect(pending[0].occurredAt).toBe(new Date(T0 + 60_000).toISOString());
    expect(h.sync.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('without a catalog it asks the server first, and takes no reading if there is still none', async () => {
    const h = harness({}, { catalog: false });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    expect(h.sync).toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();
  });

  it('a permission taken back in settings: no reading, and nothing is asked', async () => {
    const h = harness();
    h.location.granted.mockResolvedValue(false);
    await accepted(h);
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(h.location.ask).not.toHaveBeenCalled();
  });

  it('a reading that lands after the person signed out is dropped', async () => {
    const h = harness();
    let land: ((fix: Fix | null) => void) | undefined;
    h.location.fix.mockImplementation(
      () =>
        new Promise<Fix | null>(resolve => {
          land = resolve;
        }),
    );
    await accepted(h);
    h.setOwner(null);
    h.controller.sessionChanged();
    land?.({ ...FARM_POINT, accuracyM: 10, at: Date.now() });
    await h.settle();
    expect(h.store.forOwner('ana').tracker().farms).toEqual({});
    expect(h.store.forOwner('ana').pending(10)).toEqual([]);
  });

  it('the readings are never logged', async () => {
    const h = harness();
    h.location.fix.mockResolvedValue({ ...FAR_AWAY, accuracyM: 10, at: Date.now() });
    await accepted(h);
    expect(JSON.stringify(mockLogError.mock.calls)).not.toMatch(/9\.6|74\.5/);
  });
});

describe('the server pass', () => {
  async function accepted(h: Harness): Promise<void> {
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
  }

  it('the network back sends what waits', async () => {
    const h = harness();
    await accepted(h);
    const before = h.sync.mock.calls.length;
    h.controller.networkBack();
    await h.settle();
    expect(h.sync.mock.calls.length).toBe(before + 1);
  });

  it('a pass to try again is retried on a timer while on screen, with the outbox’s waits', async () => {
    const h = harness();
    h.sync.mockResolvedValue({ ...QUIET, retryLater: true });
    await accepted(h);
    const before = h.sync.mock.calls.length;
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    expect(h.sync.mock.calls.length).toBe(before + 1);
    // The background stops the timer.
    h.setActive(false);
    h.controller.setActive(false);
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS * 10);
    expect(h.sync.mock.calls.length).toBe(before + 1);
  });

  it('an account the server refuses (403) stops everything — until its role may have changed, an hour later', async () => {
    const h = harness();
    h.sync.mockResolvedValueOnce({ ...QUIET, forbidden: true });
    await accepted(h);
    const reads = h.location.fix.mock.calls.length;
    const passes = h.sync.mock.calls.length;
    h.controller.networkBack();
    h.controller.setActive(false);
    h.controller.setActive(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 3);
    expect(h.location.fix.mock.calls.length).toBe(reads);
    expect(h.sync.mock.calls.length).toBe(passes);
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);

    await jest.advanceTimersByTimeAsync(PRESENCE_FORBIDDEN_RETRY_MS);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.fix.mock.calls.length).toBeGreaterThan(reads);
    expect(CATALOG_REFRESH_AFTER_MS).toBeGreaterThan(PRESENCE_FORBIDDEN_RETRY_MS);
  });

  it('the clock and simulation signals read with a reading go with its facts', async () => {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.location.fix.mockImplementation(async () => ({
      ...FARM_POINT,
      accuracyM: 10,
      at: Date.now(),
      mocked: true,
    }));
    h.controller.sessionChanged();
    await h.settle();
    await jest.advanceTimersByTimeAsync(ARRIVAL_DWELL_MS);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    const [fact] = h.store.forOwner('ana').pending(10);
    expect(fact).toMatchObject({
      kind: PresenceKind.ARRIVAL,
      ownerId: 'ana',
      radiusM: 300,
      mocked: true,
      // The monotonic clock at the fact's own time (the first reading, a dwell before this one).
      elapsedMs: 5_000_000 - (T0 + 60_000 - (T0 + 60_000)),
      bootCount: 3,
      autoTime: true,
    });
  });
});

describe('terms not accepted', () => {
  it('pauses the record quietly: no reading, no fact, nothing on screen, no retry — until the next cold start', async () => {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.sync.mockResolvedValueOnce({ ...QUIET, noTerms: true });
    h.controller.sessionChanged();
    await h.settle();
    expect(h.store.forOwner('ana').pausedAt()).toBe(T0 + 60_000);
    const reads = h.location.fix.mock.calls.length;

    h.controller.setActive(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 6);
    expect(h.location.fix.mock.calls.length).toBe(reads);
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
    expect(mockLogError).not.toHaveBeenCalled();

    // Days later, still the app of the same start: nothing was read and nothing was asked again.
    await jest.advanceTimersByTimeAsync(5 * 24 * 60 * 60_000);
    expect(h.location.fix.mock.calls.length).toBe(reads);
    expect(h.sync).toHaveBeenCalledTimes(1);
  });
});

describe('signing out', () => {
  it('closes the stay at the last sighting under that person, forgets the tracker, keeps the queue, and stops the timers (I-R3)', async () => {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    const seen = { at: T0, signals: { mocked: false, elapsedMs: 10, bootCount: 2, autoTime: true } };
    h.store.forOwner('ana').track(
      state => ({
        state: {
          ...state,
          farms: {
            a: {
              phase: FarmPhase.INSIDE,
              since: seen,
              lastSeen: seen,
              mockedAny: false,
              watchEpoch: null,
              exited: null,
            },
          },
        },
        facts: [
          {
            farmId: 'a',
            kind: PresenceKind.ARRIVAL,
            occurredAt: T0,
            exitObserved: null,
            radiusM: 300,
            mocked: null,
            elapsedMs: null,
            bootCount: null,
            autoTime: null,
          },
        ],
      }),
      () => 'e1',
    );
    h.controller.sessionChanged();
    await h.settle();
    const reads = h.location.fix.mock.calls.length;

    h.setOwner(null);
    h.controller.sessionChanged();
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 3);

    expect(h.store.forOwner('ana').tracker().farms).toEqual({});
    const queued = h.store.forOwner('ana').pending(10);
    expect(queued.map(fact => [fact.kind, fact.ownerId, fact.exitObserved])).toEqual([
      [PresenceKind.ARRIVAL, 'ana', null],
      [PresenceKind.DEPARTURE, 'ana', false],
    ]);
    // Dated at the last sighting: the reading the app took at start, a minute after.
    expect(queued[1].occurredAt).toBe(new Date(T0 + 60_000).toISOString());
    expect(h.location.fix.mock.calls.length).toBe(reads);
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
  });

  it('detached (the provider let go), no timer runs; attached again, they do', async () => {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    h.controller.detach();
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 2);
    expect(h.location.fix).toHaveBeenCalledTimes(1);
    h.controller.attach();
    h.controller.setActive(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    expect(h.location.fix.mock.calls.length).toBeGreaterThan(1);
  });
});

describe('storage that fails', () => {
  it('a database that does not open shows nothing and never throws', async () => {
    const h = harness({
      open: () => {
        throw new Error('disco lleno');
      },
    });
    expect(() => h.controller.sessionChanged()).not.toThrow();
    await h.settle();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
    await expect(h.controller.accept()).resolves.toBeUndefined();
    expect(() => h.controller.decline()).not.toThrow();
  });
});

describe('the system’s geofences (the app closed)', () => {
  function fences(available = true, asksInSettings = false) {
    return {
      available,
      slots: 90,
      asksInSettings,
      askBackground: jest.fn(async () => true),
      canWatch: jest.fn(async () => true),
      replace: jest.fn(async (): Promise<number | null> => 1),
      clear: jest.fn(async () => true),
      epoch: jest.fn(async (): Promise<number | null> => 1),
    };
  }

  it('«continuar» asks «all the time» only after the permission while in use was granted', async () => {
    const geofences = fences();
    const h = harness({ geofences });
    h.controller.sessionChanged();
    const order: string[] = [];
    h.location.ask.mockImplementation(async () => {
      order.push('while in use');
      return true;
    });
    geofences.askBackground.mockImplementation(async () => {
      order.push('all the time');
      return true;
    });
    await h.controller.accept();
    expect(order).toEqual(['while in use', 'all the time']);

    const denied = fences();
    const d = harness({ geofences: denied });
    d.controller.sessionChanged();
    d.location.ask.mockResolvedValue(false);
    await d.controller.accept();
    expect(denied.askBackground).not.toHaveBeenCalled();
  });

  it('each reading hands the nearest farms to the system, as a plan of farms’ points only', async () => {
    const geofences = fences();
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    expect(geofences.replace).toHaveBeenCalledWith([
      {
        id: 'arrival:a',
        farmId: 'a',
        latitude: FARM_POINT.latitude,
        longitude: FARM_POINT.longitude,
        radiusM: 300,
        watch: 'arrival',
      },
    ]);
  });

  it('whatever stops the record for a person who said yes removes them: sign-out, a permission taken back, a refused account, the terms', async () => {
    const signOut = fences();
    const a = harness({ geofences: signOut });
    a.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    a.controller.sessionChanged();
    await a.settle();
    a.setOwner(null);
    a.controller.sessionChanged();
    expect(signOut.clear).toHaveBeenCalled();

    const revoked = fences();
    const c = harness({ geofences: revoked });
    c.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    c.location.granted.mockResolvedValue(false);
    c.controller.sessionChanged();
    await c.settle();
    expect(revoked.clear).toHaveBeenCalled();
    expect(revoked.replace).not.toHaveBeenCalled();

    const refused = fences();
    const d = harness({ geofences: refused });
    d.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    d.sync.mockResolvedValue({ ...QUIET, forbidden: true });
    d.controller.sessionChanged();
    await d.settle();
    expect(refused.clear).toHaveBeenCalled();

    const terms = fences();
    const e = harness({ geofences: terms });
    e.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    e.sync.mockResolvedValue({ ...QUIET, noTerms: true });
    e.controller.sessionChanged();
    await e.settle();
    expect(terms.clear).toHaveBeenCalled();
  });

  it('a phone without a person touches nothing, and opens nothing (a transition left over is removed by `background.ts`)', async () => {
    const geofences = fences();
    const h = harness({ geofences }, { owner: null });
    h.controller.sessionChanged();
    await h.settle();
    expect(geofences.clear).not.toHaveBeenCalled();
    expect(h.opened).not.toHaveBeenCalled();
  });

  it('a build without them asks nothing of them', async () => {
    const geofences = fences(false);
    const h = harness({ geofences });
    h.controller.sessionChanged();
    await h.controller.accept();
    h.controller.decline();
    await h.settle();
    expect(geofences.askBackground).not.toHaveBeenCalled();
    expect(geofences.replace).not.toHaveBeenCalled();
    expect(geofences.clear).not.toHaveBeenCalled();
  });
});

describe('the system’s geofences: what the review asked for', () => {
  function fences(asksInSettings = false) {
    return {
      available: true,
      slots: 90,
      asksInSettings,
      askBackground: jest.fn(async () => true),
      canWatch: jest.fn(async () => true),
      replace: jest.fn(async (): Promise<number | null> => 1),
      clear: jest.fn(async () => true),
      epoch: jest.fn(async (): Promise<number | null> => 1),
    };
  }

  it('Android 11+: a line says what the settings page is for before it opens; «CONTINUAR» opens it, «Ahora no» does not', async () => {
    const goOn = fences(true);
    const a = harness({ geofences: goOn });
    a.controller.sessionChanged();
    const accepting = a.controller.accept();
    await a.settle();
    expect(a.controller.snapshot().step).toBe(PresenceIntroStep.BACKGROUND);
    expect(goOn.askBackground).not.toHaveBeenCalled();
    a.controller.answerBackground(true);
    await accepting;
    expect(goOn.askBackground).toHaveBeenCalledTimes(1);
    expect(a.controller.snapshot().step).toBe(PresenceIntroStep.NONE);

    const notNow = fences(true);
    const b = harness({ geofences: notNow });
    b.controller.sessionChanged();
    const declining = b.controller.accept();
    await b.settle();
    b.controller.answerBackground(false);
    await declining;
    expect(notNow.askBackground).not.toHaveBeenCalled();
    // The record still works with the app on screen.
    expect(b.location.fix).toHaveBeenCalled();
  });

  it('without the precise position or «all the time» nothing is handed to the system, and what was there goes (M9)', async () => {
    const geofences = fences();
    geofences.canWatch.mockResolvedValue(false);
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    expect(h.location.fix).toHaveBeenCalled();
    expect(geofences.replace).not.toHaveBeenCalled();
    expect(geofences.clear).toHaveBeenCalled();
  });

  it('a catalog too old: no reading, and the old geofences go (M14)', async () => {
    const geofences = fences();
    const h = harness({ geofences }, { catalog: false });
    h.store.forOwner('ana').replaceCatalog(
      [{ id: 'a', code: '0054', site: FARM_POINT, radiusM: 300 }],
      '"v1"',
      T0 - CATALOG_MAX_AGE_MS,
    );
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(geofences.clear).toHaveBeenCalled();
  });

  it('with the system watching, a stay goes on through a long silence; without it, it does not', async () => {
    const watched = harness({ geofences: fences() });
    const unwatched = harness();
    for (const h of [watched, unwatched]) {
      h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
      h.controller.sessionChanged();
      await h.settle();
      await jest.advanceTimersByTimeAsync(ARRIVAL_DWELL_MS);
      h.controller.setActive(false);
      h.controller.setActive(true);
      await h.settle();
      h.controller.setActive(false);
      await jest.advanceTimersByTimeAsync(8 * 60 * 60_000);
      h.controller.setActive(true);
      await h.settle();
    }
    expect(watched.store.forOwner('ana').pending(10).map(f => f.kind)).toEqual([
      PresenceKind.ARRIVAL,
    ]);
    expect(unwatched.store.forOwner('ana').pending(10).map(f => f.kind)).toEqual([
      PresenceKind.ARRIVAL,
      PresenceKind.DEPARTURE,
    ]);
  });
});

describe('nothing native without a session, or after «Ahora no» (I2-1)', () => {
  function counted() {
    const calls: string[] = [];
    const track = <T>(name: string, value: T) =>
      jest.fn(async () => {
        calls.push(name);
        return value;
      });
    return {
      calls,
      geofences: {
        available: true,
        slots: 90,
        asksInSettings: true,
        askBackground: track('askBackground', true),
        canWatch: track('canWatch', true),
        replace: track<number | null>('replace', 1),
        clear: track('clear', true),
        epoch: track<number | null>('epoch', 1),
      },
    };
  }

  it('a phone without a Klima session never calls the native module', async () => {
    const { calls, geofences } = counted();
    const h = harness({ geofences }, { owner: null });
    h.controller.sessionChanged();
    h.controller.setActive(true);
    h.controller.networkBack();
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 3);
    expect(calls).toEqual([]);
  });

  it('after «Ahora no», no check, timer or resume calls it', async () => {
    const { calls, geofences } = counted();
    const h = harness({ geofences });
    h.controller.sessionChanged();
    h.controller.decline();
    for (let i = 0; i < 3; i += 1) {
      h.controller.setActive(false);
      h.controller.setActive(true);
      await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    }
    h.setOwner(null);
    h.controller.sessionChanged();
    await h.settle();
    expect(calls).toEqual([]);
  });

  it('a person who said yes and signs out does clear what was registered', async () => {
    const { calls, geofences } = counted();
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    h.setOwner(null);
    h.controller.sessionChanged();
    await h.settle();
    expect(calls).toContain('replace');
    expect(calls[calls.length - 1]).toBe('clear');
  });
});

describe('the choice on «Qué registra la app»: on, off, and on again', () => {
  function watching() {
    return {
      available: true,
      slots: 90,
      asksInSettings: false,
      askBackground: jest.fn(async () => true),
      canWatch: jest.fn(async () => true),
      replace: jest.fn(async (): Promise<number | null> => 1),
      clear: jest.fn(async () => true),
      epoch: jest.fn(async (): Promise<number | null> => 1),
    };
  }

  it('no row without a person; with one, the answer they gave', () => {
    const nobody = harness({}, { owner: null });
    nobody.controller.sessionChanged();
    expect(nobody.controller.snapshot().choice).toBe(PresenceChoice.NONE);

    const undecided = harness();
    undecided.controller.sessionChanged();
    expect(undecided.controller.snapshot().choice).toBe(PresenceChoice.OFF);

    const yes = harness();
    yes.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    yes.controller.sessionChanged();
    expect(yes.controller.snapshot().choice).toBe(PresenceChoice.ON);

    const no = harness();
    no.store.forOwner('ana').saveConsent(PresenceConsent.DECLINED);
    no.controller.sessionChanged();
    expect(no.controller.snapshot().choice).toBe(PresenceChoice.OFF);
  });

  it('turning it on shows «Antes de empezar» again; «ENTENDIDO, CONTINUAR» turns it on, «Ahora no» leaves it off', async () => {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.DECLINED);
    h.controller.sessionChanged();
    await h.settle();
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.OFF,
    });

    h.controller.offerAgain();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
    h.controller.decline();
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.OFF,
    });
    expect(h.location.ask).not.toHaveBeenCalled();

    h.controller.offerAgain();
    await h.controller.accept();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.ACCEPTED);
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.ON,
    });
    expect(h.location.ask).toHaveBeenCalledTimes(1);
    expect(h.location.fix).toHaveBeenCalled();
  });

  it('turning it off stops the readings, closes the stay at its last sighting and removes the geofences', async () => {
    const geofences = watching();
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    const lastSighting = Date.now();
    expect(h.store.forOwner('ana').tracker().farms.a?.phase).toBe(FarmPhase.INSIDE);
    const readings = h.location.fix.mock.calls.length;

    h.controller.decline();
    await h.settle();

    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.DECLINED);
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.OFF);
    expect(
      h.store
        .forOwner('ana')
        .pending(10)
        .map(fact => [fact.kind, fact.occurredAt, fact.exitObserved]),
    ).toEqual([
      [PresenceKind.ARRIVAL, new Date(T0 + 60_000).toISOString(), null],
      [PresenceKind.DEPARTURE, new Date(lastSighting).toISOString(), false],
    ]);
    expect(h.store.forOwner('ana').tracker().farms).toEqual({});
    expect(geofences.clear).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 2);
    expect(h.location.fix).toHaveBeenCalledTimes(readings);
  });

  it('a reading still being judged when the person turns it off is dropped, and registers nothing', async () => {
    const geofences = watching();
    let release: ((epoch: number | null) => void) | undefined;
    geofences.epoch.mockImplementation(
      () =>
        new Promise<number | null>(resolve => {
          release = resolve;
        }),
    );
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    expect(release).toBeDefined();

    h.controller.decline();
    release?.(1);
    await h.settle();

    expect(h.store.forOwner('ana').tracker().farms).toEqual({});
    expect(geofences.replace).not.toHaveBeenCalled();
  });

  it('a person the record is not for cannot be offered it', () => {
    const h = harness({}, { owner: null });
    h.controller.sessionChanged();
    h.controller.offerAgain();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
  });
});

describe('an answer the phone cannot keep never traps the person (I-M1)', () => {
  /** The real store, except that keeping an answer throws (a full or read-only `onsite.db`). */
  function unwritable(h: Harness): void {
    const real = h.store.forOwner.bind(h.store);
    jest.spyOn(h.store, 'forOwner').mockImplementation(ownerId => ({
      ...real(ownerId),
      saveConsent: () => {
        throw new Error('SQLITE_FULL');
      },
    }));
  }

  it('«Ahora no»: the person goes on, logged once; the next launch asks again', async () => {
    const h = harness();
    unwritable(h);
    h.controller.sessionChanged();
    await h.settle();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
    mockLogError.mockClear();

    h.controller.decline();
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.OFF,
    });
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(h.location.ask).not.toHaveBeenCalled();

    // Nothing was kept: the next launch reads no answer, so it asks again.
    expect(h.store.forOwner('ana').consent()).toBeNull();
    h.setOwner(null);
    h.controller.sessionChanged();
    h.setOwner('ana');
    h.controller.sessionChanged();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
  });

  it('«ENTENDIDO, CONTINUAR»: without a kept «sí» it is «Ahora no» for the session — nothing asked, nothing read', async () => {
    const h = harness();
    unwritable(h);
    h.controller.sessionChanged();
    await h.settle();
    mockLogError.mockClear();

    await h.controller.accept();
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS * 2);

    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.OFF,
    });
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(h.location.ask).not.toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(h.store.forOwner('ana').consent()).toBeNull();
  });
});

describe('an OFF whose save failed is saved again until it sticks (F-1)', () => {
  /** Keeping an answer fails while `failing` says so; everything else is the real store. */
  function flakySaves(h: Harness): { failing: boolean } {
    const control = { failing: true };
    const real = h.store.forOwner.bind(h.store);
    jest.spyOn(h.store, 'forOwner').mockImplementation(ownerId => {
      const store = real(ownerId);
      return {
        ...store,
        saveConsent: answer => {
          if (control.failing) throw new Error('SQLITE_FULL');
          store.saveConsent(answer);
        },
      };
    });
    return control;
  }

  /** A person who had said yes, with the record on. */
  async function onFor(h: Harness): Promise<void> {
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.ON);
  }

  it('turned off with a save that failed: off for the session, and kept at the next resume that can write', async () => {
    const h = harness();
    await onFor(h);
    const saves = flakySaves(h);

    h.controller.decline();
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.OFF);
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.ACCEPTED);

    // Still failing at the next resume: still off, still waiting to be kept.
    await jest.advanceTimersByTimeAsync(PRESENCE_RESUME_GAP_MS);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.ACCEPTED);
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.OFF);

    // The phone can write again: the next resume keeps the «no».
    saves.failing = false;
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.DECLINED);
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });

  it('a quick resume, inside the gap where no reading is due, keeps it too', async () => {
    const h = harness();
    await onFor(h);
    const saves = flakySaves(h);
    h.controller.decline();

    saves.failing = false;
    // Back at once: inside the resume gap no reading is due, but the «no» is kept.
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.DECLINED);
  });

  it('«Ahora no» on «Antes de empezar» whose save failed is kept the same way', async () => {
    const h = harness();
    h.controller.sessionChanged();
    await h.settle();
    const saves = flakySaves(h);
    h.controller.decline();
    expect(h.store.forOwner('ana').consent()).toBeNull();

    saves.failing = false;
    await jest.advanceTimersByTimeAsync(PRESENCE_RESUME_GAP_MS);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.DECLINED);
  });

  it('a later «sí» that was kept is never written over by the old «no»', async () => {
    const h = harness();
    await onFor(h);
    const saves = flakySaves(h);
    h.controller.decline();

    saves.failing = false;
    h.controller.offerAgain();
    await h.controller.accept();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.ACCEPTED);

    await jest.advanceTimersByTimeAsync(PRESENCE_RESUME_GAP_MS);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.store.forOwner('ana').consent()).toBe(PresenceConsent.ACCEPTED);
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.ON);
  });

  it('the same person set up again before it was kept stays off; another person is never given it', async () => {
    const h = harness();
    await onFor(h);
    flakySaves(h);
    h.controller.decline();
    h.location.fix.mockClear();

    // The same person, set up again (the provider remounted): the stored «sí» does not win.
    h.controller.sessionChanged();
    await h.settle();
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.OFF);
    expect(h.location.fix).not.toHaveBeenCalled();

    // Someone else signs in: their own answer, untouched.
    jest.restoreAllMocks();
    h.store.forOwner('beto').saveConsent(PresenceConsent.ACCEPTED);
    h.setOwner('beto');
    h.controller.sessionChanged();
    await h.settle();
    expect(h.store.forOwner('beto').consent()).toBe(PresenceConsent.ACCEPTED);
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.ON);
  });
});

describe('the row’s third state: on, without the location permission', () => {
  it('a «sí» whose permission was denied, or later taken back, says so; given again, it says «on»', async () => {
    const h = harness();
    h.location.ask.mockResolvedValue(false);
    h.controller.sessionChanged();
    await h.controller.accept();
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.ON_WITHOUT_LOCATION);

    // Given in the phone's settings, and back to the app at once (inside the resume gap).
    h.location.granted.mockResolvedValue(true);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.ON);

    h.location.granted.mockResolvedValue(false);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.ON_WITHOUT_LOCATION);
  });

  it('a person who said no is never asked about the permission', async () => {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.DECLINED);
    h.controller.sessionChanged();
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.controller.snapshot().choice).toBe(PresenceChoice.OFF);
  });

  it('where checking is asking (iOS, after «Permitir una vez»), a quick resume does not check again: no dialog from it (F-2)', async () => {
    const h = harness();
    Object.assign(h.location, { checkAsks: true });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    h.location.granted.mockClear();

    // Back at once, inside the resume gap: nothing is asked of the system.
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.location.ask).not.toHaveBeenCalled();
  });

  it('where checking never asks (Android), the quick resume still refreshes the row', async () => {
    const h = harness();
    Object.assign(h.location, { checkAsks: false });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    h.location.granted.mockClear();
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.granted).toHaveBeenCalledTimes(1);
  });
});

describe('the intro asked for from the row shows in place (M4-b)', () => {
  it('is marked as offered from its «sí» through the Android 11+ line, and only then let go', async () => {
    const geofences = {
      available: true,
      slots: 90,
      asksInSettings: true,
      askBackground: jest.fn(async () => true),
      canWatch: jest.fn(async () => true),
      replace: jest.fn(async (): Promise<number | null> => 1),
      clear: jest.fn(async () => true),
      epoch: jest.fn(async (): Promise<number | null> => 1),
    };
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.DECLINED);
    h.controller.sessionChanged();
    expect(h.controller.snapshot().offered).toBe(false);

    h.controller.offerAgain();
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.INTRO,
      offered: true,
    });
    const accepting = h.controller.accept();
    await h.settle();
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.BACKGROUND,
      offered: true,
    });
    h.controller.answerBackground(false);
    await accepting;
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.ON,
      offered: false,
    });
  });

  it('the first-time intro is never offered: it stays in the gate', () => {
    const h = harness();
    h.controller.sessionChanged();
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.INTRO,
      offered: false,
    });
  });
});

describe('ledger: removals that fail, and the end of the 403 wait', () => {
  it('a removal the system refused is tried again at the next check', async () => {
    const geofences = {
      available: true,
      slots: 90,
      asksInSettings: false,
      askBackground: jest.fn(async () => true),
      canWatch: jest.fn(async () => true),
      replace: jest.fn(async (): Promise<number | null> => 1),
      clear: jest.fn(async () => false),
      epoch: jest.fn(async (): Promise<number | null> => 1),
    };
    const h = harness({ geofences });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.location.granted.mockResolvedValue(false);
    h.controller.sessionChanged();
    await h.settle();
    expect(geofences.clear).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    expect(geofences.clear).toHaveBeenCalledTimes(2);
  });

  it('when the hour after a 403 is over, a «Antes de empezar» it hid shows then, not at some later moment', async () => {
    const h = harness();
    h.sync.mockResolvedValue({ ...QUIET, forbidden: true });
    h.controller.sessionChanged();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
    h.controller.networkBack();
    await h.settle();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.NONE);
    const listener = jest.fn();
    h.controller.subscribe(listener);
    await jest.advanceTimersByTimeAsync(PRESENCE_FORBIDDEN_RETRY_MS);
    expect(listener).toHaveBeenCalled();
    expect(h.controller.snapshot().step).toBe(PresenceIntroStep.INTRO);
  });
});

describe('a capture under way on a home holds the record (M6 / L1: no dialog over a recording)', () => {
  async function accepted(h: Harness): Promise<void> {
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    h.location.granted.mockClear();
    h.location.fix.mockClear();
  }

  it('with a recording in progress, a check tick and a resume ask nothing of the system; they run once it is kept', async () => {
    const h = harness();
    Object.assign(h.location, { checkAsks: true });
    await accepted(h);

    h.controller.hold(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    h.controller.setActive(false);
    await jest.advanceTimersByTimeAsync(PRESENCE_RESUME_GAP_MS);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(h.location.ask).not.toHaveBeenCalled();

    // The recording is kept: what came due runs once, not once per tick.
    h.controller.hold(false);
    await h.settle();
    expect(h.location.granted).toHaveBeenCalledTimes(1);
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });

  it('a quick resume while held does not refresh the row either; it does once let go', async () => {
    const h = harness();
    Object.assign(h.location, { checkAsks: false });
    await accepted(h);

    h.controller.hold(true);
    h.controller.setActive(false);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.granted).not.toHaveBeenCalled();

    h.controller.hold(false);
    await h.settle();
    expect(h.location.granted).toHaveBeenCalledTimes(1);
    expect(h.location.fix).not.toHaveBeenCalled();
  });

  it('a hold that ends with nothing due runs nothing', async () => {
    const h = harness();
    await accepted(h);
    h.controller.hold(true);
    h.controller.hold(false);
    await h.settle();
    expect(h.location.granted).not.toHaveBeenCalled();
    expect(h.location.fix).not.toHaveBeenCalled();
  });

  it('a check whose permission answer lands after a capture started takes no reading until it ends', async () => {
    const h = harness();
    await accepted(h);
    let answer: (granted: boolean) => void = () => undefined;
    h.location.granted.mockImplementationOnce(
      () =>
        new Promise<boolean>(resolve => {
          answer = resolve;
        }),
    );
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    expect(h.location.granted).toHaveBeenCalledTimes(1);

    h.controller.hold(true);
    answer(true);
    await h.settle();
    expect(h.location.fix).not.toHaveBeenCalled();

    h.controller.hold(false);
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });

  it('let go while the app is away: nothing runs then, the next resume checks as usual', async () => {
    const h = harness();
    await accepted(h);
    h.controller.hold(true);
    await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    h.setActive(false);
    h.controller.setActive(false);
    h.controller.hold(false);
    await h.settle();
    expect(h.location.granted).not.toHaveBeenCalled();

    h.setActive(true);
    h.controller.setActive(true);
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });
});

describe('a person the record is not for gets an empty catalog (I-2): quiet', () => {
  it('no reading, nothing on screen, nothing logged, and the catalog is asked again only when due — never a storm', async () => {
    const asked: string[] = [];
    // The server answers no farm to whoever the record is not for (`presence_farms()`), with its version.
    const api: OnsiteApi = {
      async request<T>(): Promise<T> {
        throw new Error('the catalog and the facts go through requestRaw');
      },
      async requestRaw<T>(route: string): Promise<OnsiteResponse<T>> {
        asked.push(route);
        return {
          status: 200,
          headers: new Headers({ etag: '"vacio"' }),
          body: [] as T,
        };
      },
    };
    let real: PresenceSync | null = null;
    const h = harness(
      { sync: async () => (real ? real.run() : QUIET) },
      { catalog: false },
    );
    real = createPresenceSync({
      open: () => h.store,
      api,
      tokens: { epoch: () => 0 },
      ownerId: () => 'ana',
      isConnected: async () => true,
      newId: () => 'device-1',
    });
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    h.controller.sessionChanged();
    await h.settle();
    const shownAtStart = h.controller.snapshot();

    // An hour of checks on screen, and a resume.
    await jest.advanceTimersByTimeAsync(6 * PRESENCE_FIX_EVERY_MS);
    h.controller.setActive(false);
    await jest.advanceTimersByTimeAsync(PRESENCE_RESUME_GAP_MS);
    h.controller.setActive(true);
    await h.settle();

    expect(asked).toEqual(['/api/presence/farms']);
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(h.store.forOwner('ana').pending(10)).toEqual([]);
    expect(mockLogError).not.toHaveBeenCalled();
    expect(h.controller.snapshot()).toBe(shownAtStart);
    expect(h.controller.snapshot()).toMatchObject({
      step: PresenceIntroStep.NONE,
      choice: PresenceChoice.ON,
    });

    // Asked again once it is due, as any catalog is: then, if it is still empty, quiet again.
    await jest.advanceTimersByTimeAsync(CATALOG_REFRESH_AFTER_MS);
    expect(asked).toEqual(['/api/presence/farms', '/api/presence/farms']);
    expect(h.location.fix).not.toHaveBeenCalled();
    expect(mockLogError).not.toHaveBeenCalled();
  });
});

describe('the arrival burst on screen: a vague reading on a farm asks for a few sharper ones', () => {
  /** On the farm, but a network fix: too vague to say the phone is inside. */
  const vague = () => ({ ...FARM_POINT, accuracyM: 400, at: Date.now(), mocked: false });
  /** Inside the farm, sharp, at a point that is nobody's farm: it must never be kept. */
  const sharp = () => ({ latitude: 9.5000123, longitude: -74.5000456, accuracyM: 8, at: Date.now(), mocked: false });

  function accepted(): Harness {
    const h = harness();
    h.store.forOwner('ana').saveConsent(PresenceConsent.ACCEPTED);
    return h;
  }

  it('a sharp one starts the arrival, at its own time; the permission is not asked again', async () => {
    const h = accepted();
    h.location.fix.mockImplementationOnce(async () => vague());
    h.location.fix.mockImplementationOnce(async () => {
      jest.setSystemTime(Date.now() + 3_000);
      return sharp();
    });
    h.controller.sessionChanged();
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(2);
    expect(h.location.fix.mock.calls[1][0]).toMatchObject({ maximumAgeMs: 0 });
    expect(h.location.granted).toHaveBeenCalledTimes(1);
    expect(h.store.forOwner('ana').tracker().farms.a).toMatchObject({
      phase: FarmPhase.ARRIVING,
      since: { at: T0 + 63_000 },
    });
    // Judged and dropped: what the record keeps holds no coordinate of it.
    const ana = h.store.forOwner('ana');
    const kept = JSON.stringify([ana.tracker(), ana.pending(50), ana.bursts()]);
    expect(kept).not.toMatch(/9\.5000123|74\.5000456|latitude|longitude|accuracy/);
    expect(ana.bursts()).toEqual({
      recent: { a: [T0 + 60_000] },
      day: { since: T0 + 60_000, count: 1 },
    });
  });

  it('a sharp reading on screen needs none', async () => {
    const h = accepted();
    h.controller.sessionChanged();
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(1);
  });

  it('a capture that starts while it runs stops it, and what lands then is not judged', async () => {
    const h = accepted();
    h.location.fix.mockImplementationOnce(async () => vague());
    h.location.fix.mockImplementationOnce(async () => {
      h.controller.hold(true);
      return sharp();
    });
    h.controller.sessionChanged();
    await h.settle();
    expect(h.location.fix).toHaveBeenCalledTimes(2);
    expect(h.store.forOwner('ana').tracker().farms).toEqual({});
  });

  it('on screen too, a farm gets at most its hourly bursts', async () => {
    const h = accepted();
    h.location.fix.mockImplementation(async () => vague());
    h.controller.sessionChanged();
    await h.settle();
    for (let i = 0; i < 5; i += 1) {
      await jest.advanceTimersByTimeAsync(PRESENCE_FIX_EVERY_MS);
    }
    // Six checks in the hour: six readings of their own, plus three bursts of three.
    expect(h.location.fix).toHaveBeenCalledTimes(6 + 3 * 3);
  });
});
