/**
 * @jest-environment node
 *
 * The record may be incomplete, but it never states a time that has no
 * evidence behind it. The reviewer's probes (round 1, a–g) as tests: each
 * departure is dated at an observed exit under an unbroken watch, or at the
 * last sharp reading on the farm, never later.
 */
import { PresenceKind } from '~/features/presence/types';
import type { PresenceFarm } from '~/features/visits/presence';
import {
  closeStays,
  confirmWatch,
  EMPTY_TRACKER,
  PRESENCE_WATCHED_SILENCE_MAX_MS,
  settleTracker,
  SystemTransition,
  trackFix,
  UNKNOWN_SIGNALS,
} from '../../../src/onsite/presence/tracker';
import type {
  Fix,
  PresenceEvent,
  ReadingSignals,
  TrackerState,
} from '../../../src/onsite/presence/tracker';
import { GeofenceWatch } from '../../../src/platform/geofences';

const M = 60_000;
const H = 60 * M;
const X: PresenceFarm = { id: 'x', code: '0001', site: { latitude: 9.24, longitude: -74.75 }, radiusM: 300 };
const Y: PresenceFarm = {
  id: 'y',
  code: '0002',
  site: { latitude: 9.24 + 500 / 111_195, longitude: -74.75 },
  radiusM: 300,
};
const D8 = Date.parse('2026-12-02T13:00:00.000Z'); // 08:00 Bogotá

function at(latitude: number, time: number, accuracyM = 10, extra: Partial<Fix> = {}): Fix {
  return { latitude, longitude: -74.75, accuracyM, at: time, ...extra };
}
const onX = (t: number, extra: Partial<Fix> = {}) => at(9.24, t, 10, extra);
const atY = (t: number, extra: Partial<Fix> = {}) => at(9.24 + 500 / 111_195, t, 10, extra);
const band = (t: number, extra: Partial<Fix> = {}) => at(9.24 + 450 / 111_195, t, 10, extra);
const far = (t: number, extra: Partial<Fix> = {}) => at(9.4, t, 10, extra);

function exit(farmId: string, watch: GeofenceWatch, epoch: number): Partial<Fix> {
  return {
    trigger: { transition: SystemTransition.EXIT, circles: [{ farmId, watch }] },
    watchEpoch: epoch,
  };
}
function enter(farmId: string, watch: GeofenceWatch, epoch: number): Partial<Fix> {
  return {
    trigger: { transition: SystemTransition.ENTER, circles: [{ farmId, watch }] },
    watchEpoch: epoch,
  };
}

interface Step {
  fix?: Fix;
  /** The geofences were registered under `epoch` right after the previous reading. */
  registered?: number;
}

/** Feeds readings; after a `registered` step, the farms freshly seen by the previous reading are watched under it. */
function run(steps: readonly (Fix | Step)[], farms = [X], from: TrackerState = EMPTY_TRACKER) {
  let state = from;
  let lastAt: number | null = null;
  const events: PresenceEvent[] = [];
  for (const item of steps) {
    const step: Step = 'at' in item ? { fix: item } : item;
    if (step.fix) {
      const result = trackFix(state, step.fix, farms);
      state = result.state;
      events.push(...result.events);
      lastAt = step.fix.at;
    }
    if (step.registered !== undefined && lastAt !== null) {
      state = confirmWatch(state, farms.map(farm => farm.id), step.registered, lastAt);
    }
  }
  return { events, state };
}

const brief = (events: readonly PresenceEvent[]) =>
  events.map(event => [event.farmId, event.kind, event.occurredAt, event.exitObserved]);

describe('departures under a broken or a new watch (C1-R a, b)', () => {
  it('a: the initial EXIT fired after a re-registration, long after leaving, is never the departure time', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      // Battery dead at the farm; booted at home: the restore re-registers (epoch 2) and fires an EXIT.
      far(D8 + 13 * H, exit('x', GeofenceWatch.OUTER, 2)),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
    ]);
  });

  it('b: a watch broken overnight never bridges the night: the stay ends when last seen, and a new one starts', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      // Location off on the way home (the system dropped the geofences: epoch 2); back at the farm the next morning.
      onX(D8 + 23 * H, { watchEpoch: 2 }),
      onX(D8 + 23 * H + 3 * M, { watchEpoch: 2 }),
      { registered: 2 },
      far(D8 + 33 * H, exit('x', GeofenceWatch.INNER, 2)),
      far(D8 + 33 * H + 10 * M, { watchEpoch: 2 }),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
      ['x', PresenceKind.ARRIVAL, D8 + 23 * H, null],
      ['x', PresenceKind.DEPARTURE, D8 + 33 * H, true],
    ]);
  });

  it('an inner EXIT under the unbroken watch is the observed crossing', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      far(D8 + 9 * H, exit('x', GeofenceWatch.INNER, 1)),
      far(D8 + 9 * H + 20 * M, { watchEpoch: 1 }),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 9 * H, true],
    ]);
  });

  it('an inner EXIT and a re-entry within the flap window is no departure', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      band(D8 + 2 * H, exit('x', GeofenceWatch.INNER, 1)),
      onX(D8 + 2 * H + 2 * M, enter('x', GeofenceWatch.INNER, 1)),
      far(D8 + 9 * H, exit('x', GeofenceWatch.INNER, 1)),
      far(D8 + 9 * H + 20 * M, { watchEpoch: 1 }),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 9 * H, true],
    ]);
  });
});

describe('the outer ring never keeps a stay open (C1-R c)', () => {
  it('c: at the adjacent farm, X closes at its inner EXIT', () => {
    const { events } = run(
      [
        onX(D8, { watchEpoch: 1 }),
        onX(D8 + 3 * M, { watchEpoch: 1 }),
        { registered: 1 },
        at(9.24 + 300.5 / 111_195, D8 + 58 * M, 10, exit('x', GeofenceWatch.INNER, 1)),
        atY(D8 + 60 * M, enter('y', GeofenceWatch.ARRIVAL, 1)),
        atY(D8 + 63 * M, {
          trigger: { transition: SystemTransition.DWELL, circles: [{ farmId: 'y', watch: GeofenceWatch.ARRIVAL }] },
          watchEpoch: 1,
        }),
        far(D8 + 13 * H, exit('x', GeofenceWatch.OUTER, 1)),
      ],
      [X, Y],
    );
    // The crossing out of X, 200 m from Y's point, is already a sighting of Y.
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['y', PresenceKind.ARRIVAL, D8 + 58 * M, null],
      ['x', PresenceKind.DEPARTURE, D8 + 58 * M, true],
      ['y', PresenceKind.DEPARTURE, D8 + 63 * M, false],
    ]);
  });

  it('c, without an inner EXIT: X closes when last seen on it, never at the outer EXIT', () => {
    const { events } = run(
      [
        onX(D8, { watchEpoch: 1 }),
        onX(D8 + 3 * M, { watchEpoch: 1 }),
        { registered: 1 },
        atY(D8 + 60 * M, enter('y', GeofenceWatch.ARRIVAL, 1)),
        atY(D8 + 63 * M, {
          trigger: { transition: SystemTransition.DWELL, circles: [{ farmId: 'y', watch: GeofenceWatch.ARRIVAL }] },
          watchEpoch: 1,
        }),
        far(D8 + 13 * H, exit('x', GeofenceWatch.OUTER, 1)),
      ],
      [X, Y],
    );
    expect(brief(events).filter(([farm, kind]) => farm === 'x' && kind === PresenceKind.DEPARTURE)).toEqual([
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
    ]);
  });

  it('a pending inner exit is closed by the next run of the app after the flap window, without a reading', () => {
    const exited = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      band(D8 + 2 * H, exit('x', GeofenceWatch.INNER, 1)),
    ]);
    const early = settleTracker(exited.state, D8 + 2 * H + 4 * M);
    expect(early.events).toEqual([]);
    const settled = settleTracker(exited.state, D8 + 2 * H + 5 * M);
    expect(brief(settled.events)).toEqual([['x', PresenceKind.DEPARTURE, D8 + 2 * H, true]]);
  });
});

describe('only sharp readings on the farm count as seen (I-R1)', () => {
  it('d: on screen, a far reading 14 min after the last one on the farm dates nothing later than that one', () => {
    const { events } = run([onX(D8 + 11 * H + 40 * M), onX(D8 + 11 * H + 50 * M), far(D8 + 12 * H + 4 * M)]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8 + 11 * H + 40 * M, null],
      ['x', PresenceKind.DEPARTURE, D8 + 11 * H + 50 * M, false],
    ]);
  });

  it('a far reading right after the last one on the farm (within 2 min) is an observed exit, still dated at the last sighting', () => {
    const { events } = run([
      onX(D8),
      onX(D8 + 6 * M),
      far(D8 + 7 * M),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 6 * M, true],
    ]);
  });

  it('e: band readings never keep an arrival alive', () => {
    const { events } = run([onX(D8), band(D8 + 14 * M), band(D8 + 28 * M), band(D8 + 42 * M), onX(D8 + 55 * M)]);
    expect(events).toEqual([]);
  });

  it('f: band readings never extend a stay', () => {
    const { events } = run([
      onX(D8 + 11 * H),
      onX(D8 + 11 * H + 5 * M),
      band(D8 + 11 * H + 15 * M),
      band(D8 + 11 * H + 28 * M),
      far(D8 + 11 * H + 40 * M),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8 + 11 * H, null],
      ['x', PresenceKind.DEPARTURE, D8 + 11 * H + 5 * M, false],
    ]);
  });

  it('a reading inside r + accuracy but outside r is not a sighting', () => {
    const edge = at(9.24 + 320 / 111_195, D8, 30);
    expect(run([edge, { ...edge, at: D8 + 3 * M }]).events).toEqual([]);
  });
});

describe('a stay is never left open (I-R3)', () => {
  const inside = () => run([onX(D8, { watchEpoch: 1 }), onX(D8 + 3 * M, { watchEpoch: 1 }), { registered: 1 }]).state;

  it('sign-out closes it when last seen', () => {
    const closed = closeStays(inside());
    expect(brief(closed)).toEqual([['x', PresenceKind.DEPARTURE, D8 + 3 * M, false]]);
  });

  it('a farm leaving the catalog closes it when last seen', () => {
    const { events, state } = run([far(D8 + 4 * H)], [Y], inside());
    expect(brief(events)).toEqual([['x', PresenceKind.DEPARTURE, D8 + 3 * M, false]]);
    expect(state.farms.x).toBeUndefined();
  });

  it('g: a clock that ran ahead and came back closes it at the latest time not after the reading', () => {
    // The 5 h reading came from a clock that ran ahead (watched, so it extended the stay); now the clock is back.
    const ahead = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      onX(D8 + 5 * H, { watchEpoch: 1 }),
    ]);
    const back = run([far(D8 + 10 * M)], [X], ahead.state);
    // The last sighting is «in the future»: the entry is the latest time not after the reading.
    expect(brief(back.events)).toEqual([['x', PresenceKind.DEPARTURE, D8, false]]);
    expect(back.state.farms).toEqual({});
  });
});

describe('the signals of a fact are those of the reading that set its time (I-R2)', () => {
  const signals = (elapsedMs: number, mocked: boolean): ReadingSignals => ({
    mocked,
    elapsedMs,
    bootCount: 4,
    autoTime: true,
  });

  it('an arrival carries the first reading’s clock, and is mocked if any of its readings was', () => {
    const { events } = run([
      onX(D8, { signals: signals(1_000, true) }),
      onX(D8 + 3 * M, { signals: signals(181_000, false) }),
    ]);
    expect(events[0].signals).toEqual({ mocked: true, elapsedMs: 1_000, bootCount: 4, autoTime: true });
  });

  it('a departure dated at the last sighting carries that reading’s clock, never the later one’s', () => {
    const { events } = run([
      onX(D8, { signals: signals(1_000, false) }),
      onX(D8 + 3 * M, { signals: signals(181_000, false) }),
      far(D8 + 5 * H, { signals: signals(18_001_000, false) }),
    ]);
    expect(events[1]).toMatchObject({ kind: PresenceKind.DEPARTURE, occurredAt: D8 + 3 * M });
    expect(events[1].signals.elapsedMs).toBe(181_000);
  });

  it('an unknown reading has unknown signals', () => {
    const { events } = run([onX(D8), onX(D8 + 3 * M)]);
    expect(events[0].signals).toEqual(UNKNOWN_SIGNALS);
  });
});

describe('exitObserved is settled before a departure is ever queued (the server keeps the first claim)', () => {
  it('a departure waiting for its flap window is not emitted yet: nothing to send until it is settled', () => {
    const { events, state } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      band(D8 + 2 * H, exit('x', GeofenceWatch.INNER, 1)),
      band(D8 + 2 * H + 3 * M, { watchEpoch: 1 }),
    ]);
    expect(events.filter(event => event.kind === PresenceKind.DEPARTURE)).toEqual([]);
    expect(state.farms.x.exited?.at).toBe(D8 + 2 * H);
  });

  it('once a departure is out, a later exit of the same stay changes nothing and mints nothing', () => {
    const left = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      far(D8 + 5 * H, { watchEpoch: 1 }),
    ]);
    expect(brief(left.events.filter(event => event.kind === PresenceKind.DEPARTURE))).toEqual([
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
    ]);
    // The system's exit for that stay arrives late (an expedited job behind a normal one).
    const late = run([far(D8 + 5 * H + 10 * M, exit('x', GeofenceWatch.INNER, 1))], [X], left.state);
    expect(late.events).toEqual([]);
  });
});

describe('watched silence has a limit (C1-R2 c), and breaks the epoch cannot see', () => {
  it('b: a sighting the next morning under an epoch that never moved (a reboot whose boot receiver never ran) does not bridge the night', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      onX(D8 + 23 * H, { watchEpoch: 1 }),
      onX(D8 + 23 * H + 3 * M, { watchEpoch: 1 }),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
      ['x', PresenceKind.ARRIVAL, D8 + 23 * H, null],
    ]);
  });

  it('b3: an inner EXIT the next day under the same epoch (the system missed the real one) is no observed exit', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      far(D8 + 33 * H, exit('x', GeofenceWatch.INNER, 1)),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
    ]);
  });

  it('within the limit, an observed exit after hours of watched silence is still observed', () => {
    expect(PRESENCE_WATCHED_SILENCE_MAX_MS).toBe(12 * H);
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      far(D8 + 3 * M + 12 * H, exit('x', GeofenceWatch.INNER, 1)),
      far(D8 + 3 * M + 12 * H + 10 * M, { watchEpoch: 1 }),
    ]);
    expect(brief(events)[1]).toEqual(['x', PresenceKind.DEPARTURE, D8 + 3 * M + 12 * H, true]);
    const beyond = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      far(D8 + 3 * M + 12 * H + 1, exit('x', GeofenceWatch.INNER, 1)),
    ]);
    expect(brief(beyond.events)[1]).toEqual(['x', PresenceKind.DEPARTURE, D8 + 3 * M, false]);
  });

  it('a reboot breaks the watch even when the epoch did not move (the boot counts differ)', () => {
    const boot = (bootCount: number): Partial<Fix> => ({
      watchEpoch: 1,
      signals: { mocked: false, elapsedMs: null, bootCount, autoTime: true },
    });
    const { events } = run([
      onX(D8, boot(4)),
      onX(D8 + 3 * M, boot(4)),
      { registered: 1 },
      onX(D8 + 3 * H, boot(5)),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
    ]);
    const exitAfterReboot = run([
      onX(D8, boot(4)),
      onX(D8 + 3 * M, boot(4)),
      { registered: 1 },
      far(D8 + 3 * H, { ...exit('x', GeofenceWatch.INNER, 1), signals: boot(5).signals }),
    ]);
    expect(brief(exitAfterReboot.events)[1]).toEqual(['x', PresenceKind.DEPARTURE, D8 + 3 * M, false]);
  });

  it('k: a sighting while a transition is still in flight comes under the epoch its delivery moved to, and splits the stay', () => {
    const { events } = run([
      onX(D8, { watchEpoch: 1 }),
      onX(D8 + 3 * M, { watchEpoch: 1 }),
      { registered: 1 },
      // 12:00 on screen; the 10:00 exit was delivered (the epoch moved to 2), its job has not run yet.
      onX(D8 + 4 * H, { watchEpoch: 2 }),
      // The deferred exit arrives late, under the epoch it came in: stale, it changes nothing.
      far(D8 + 2 * H, exit('x', GeofenceWatch.INNER, 1)),
    ]);
    expect(brief(events)).toEqual([
      ['x', PresenceKind.ARRIVAL, D8, null],
      ['x', PresenceKind.DEPARTURE, D8 + 3 * M, false],
    ]);
  });

  it('a late delivery is told from a clock that went back by the monotonic clock of the same boot (M2-c)', () => {
    const clock = (elapsedMs: number): Partial<Fix> => ({
      signals: { mocked: false, elapsedMs, bootCount: 7, autoTime: true },
    });
    const ahead = run([
      onX(D8, clock(1_000_000)),
      onX(D8 + 3 * M, clock(1_180_000)),
      onX(D8 + 3 * H, clock(11_800_000)),
    ]);
    // A reading from 2 h before, same boot and an earlier monotonic time: old, not a clock change.
    const late = run([far(D8 + H, clock(4_600_000))], [X], ahead.state);
    expect(late.events).toEqual([]);
    expect(late.state).toEqual(ahead.state);
  });
});
