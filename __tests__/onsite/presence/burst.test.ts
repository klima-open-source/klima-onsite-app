/**
 * @jest-environment node
 *
 * The arrival burst: a few precise readings, only when the system says the
 * phone came to a farm (or a reading on screen landed near one too vaguely to
 * say), stopped as soon as the tracker has what it needs, and capped per
 * burst, per farm and per day so that no edge of a farm can keep the GPS on.
 */
import type { PresenceFarm } from '~/features/visits/presence';
import {
  BURST_FIX_TIMEOUT_MS,
  BURST_MAX_FIXES,
  BURST_MAX_MS,
  BURST_MAX_PER_DAY,
  BURST_MAX_PER_FARM_PER_HOUR,
  burstAfter,
  burstAllowed,
  burstFarmOf,
  EMPTY_BURST_LOG,
  withBurst,
} from '../../../src/onsite/presence/burst';
import type { BurstLog } from '../../../src/onsite/presence/burst';
import {
  ARRIVAL_DWELL_MS,
  EMPTY_TRACKER,
  FarmPhase,
  SystemTransition,
  trackFix,
} from '../../../src/onsite/presence/tracker';
import type { Fix, TrackerState } from '../../../src/onsite/presence/tracker';
import { GeofenceWatch } from '../../../src/platform/geofences';

const S = 1_000;
const M = 60 * S;
const H = 60 * M;
const X: PresenceFarm = { id: 'x', code: '0001', site: { latitude: 9.24, longitude: -74.75 }, radiusM: 300 };
const Y: PresenceFarm = { id: 'y', code: '0002', site: { latitude: 9.3, longitude: -74.75 }, radiusM: 300 };
const FARMS = [X, Y];
const T0 = Date.parse('2026-12-02T13:00:00.000Z');

function at(latitude: number, time: number, accuracyM: number | null, extra: Partial<Fix> = {}): Fix {
  return { latitude, longitude: -74.75, accuracyM, at: time, ...extra };
}
/** On X, sharp: a sighting. */
const sharpOnX = (t: number, extra: Partial<Fix> = {}) => at(9.24, t, 10, extra);
/** On X, but too vague to say it is inside (a network fix). */
const vagueOnX = (t: number, extra: Partial<Fix> = {}) => at(9.24, t, 400, extra);
/** Sharp, 440 m from X's centre: outside its radius, in its band. */
const sharpBandX = (t: number, extra: Partial<Fix> = {}) => at(9.24 + 440 / 111_195, t, 10, extra);
const sharpFar = (t: number) => at(9.6, t, 10);

function transition(kind: SystemTransition, watch: GeofenceWatch, farmId = 'x'): Partial<Fix> {
  return { trigger: { transition: kind, circles: [{ farmId, watch }] } };
}

function judged(fix: Fix, state: TrackerState = EMPTY_TRACKER): TrackerState {
  return trackFix(state, fix, FARMS).state;
}

describe('which farm a burst is for', () => {
  it.each([
    ['ENTER of an arrival circle, vague reading', vagueOnX(T0, transition(SystemTransition.ENTER, GeofenceWatch.ARRIVAL)), 'x'],
    ['DWELL of an arrival circle, vague reading', vagueOnX(T0, transition(SystemTransition.DWELL, GeofenceWatch.ARRIVAL)), 'x'],
    ['ENTER of an entered farm’s inner circle, vague reading', vagueOnX(T0, transition(SystemTransition.ENTER, GeofenceWatch.INNER)), 'x'],
    ['ENTER whose own reading is already a sighting', sharpOnX(T0, transition(SystemTransition.ENTER, GeofenceWatch.ARRIVAL)), null],
    ['EXIT, whatever the reading', vagueOnX(T0, transition(SystemTransition.EXIT, GeofenceWatch.ARRIVAL)), null],
    ['EXIT of the outer ring', vagueOnX(T0, transition(SystemTransition.EXIT, GeofenceWatch.OUTER)), null],
    ['ENTER of a farm not in the catalog', vagueOnX(T0, transition(SystemTransition.ENTER, GeofenceWatch.ARRIVAL, 'zz')), null],
    ['a reading on screen, vague, on a farm', vagueOnX(T0), 'x'],
    ['a reading on screen, sharp, in the band (outside the radius)', sharpBandX(T0), null],
    ['a reading on screen, sharp, inside', sharpOnX(T0), null],
    ['a reading on screen, far from every farm', sharpFar(T0), null],
    ['a reading on screen with no accuracy at all, far', at(9.6, T0, null), null],
  ])('%s', (_, fix, farmId) => {
    expect(burstFarmOf(fix, FARMS, judged(fix))?.id ?? null).toBe(farmId);
  });

  it('a vague reading on screen near a farm already entered asks for nothing: no arrival to start or confirm', () => {
    let state = judged(sharpOnX(T0));
    state = judged(sharpOnX(T0 + ARRIVAL_DWELL_MS), state);
    expect(state.farms.x?.phase).toBe(FarmPhase.INSIDE);
    const vague = vagueOnX(T0 + 5 * M);
    expect(burstFarmOf(vague, FARMS, judged(vague, state))).toBeNull();
  });
});

describe('the caps: per farm per hour, per day', () => {
  const logOf = (recent: Record<string, number[]>, day: BurstLog['day'] = null): BurstLog => ({ recent, day });

  it('a farm gets at most its hourly bursts, then waits for the hour to pass', () => {
    let log: BurstLog = EMPTY_BURST_LOG;
    for (let i = 0; i < BURST_MAX_PER_FARM_PER_HOUR; i += 1) {
      expect(burstAllowed(log, 'x', T0 + i * M)).toBe(true);
      log = withBurst(log, 'x', T0 + i * M);
    }
    expect(burstAllowed(log, 'x', T0 + 30 * M)).toBe(false);
    // Another farm is counted apart.
    expect(burstAllowed(log, 'y', T0 + 30 * M)).toBe(true);
    expect(burstAllowed(log, 'x', T0 + H + 3 * M)).toBe(true);
  });

  it('every farm together gets at most the daily total, however the bursts are spread', () => {
    let log: BurstLog = EMPTY_BURST_LOG;
    for (let i = 0; i < BURST_MAX_PER_DAY; i += 1) {
      expect(burstAllowed(log, `f${i}`, T0 + i * H)).toBe(true);
      log = withBurst(log, `f${i}`, T0 + i * H);
    }
    expect(burstAllowed(log, 'new', T0 + 12 * H)).toBe(false);
    // A day after the first burst the count starts over.
    expect(burstAllowed(log, 'new', T0 + 24 * H)).toBe(true);
    expect(withBurst(log, 'new', T0 + 24 * H).day).toEqual({ since: T0 + 24 * H, count: 1 });
  });

  it('keeps no farm’s time beyond the hour, and no farm at all in the day count', () => {
    let log: BurstLog = EMPTY_BURST_LOG;
    log = withBurst(log, 'x', T0);
    log = withBurst(log, 'y', T0 + 40 * M);
    log = withBurst(log, 'x', T0 + 90 * M);
    expect(log.recent).toEqual({ y: [T0 + 40 * M], x: [T0 + 90 * M] });
    log = withBurst(log, 'y', T0 + 3 * H);
    expect(log.recent).toEqual({ y: [T0 + 3 * H] });
    expect(log.day).toEqual({ since: T0, count: 4 });
    // What is on disk reads as counts: no farm id next to a time older than the hour.
    expect(JSON.stringify(log)).not.toContain(String(T0 + 90 * M));
  });

  it('a time more than an hour ahead of the clock is dropped, as the tracker does; an hour ahead still counts', () => {
    const wild = logOf(
      { x: Array.from({ length: BURST_MAX_PER_FARM_PER_HOUR }, () => T0 + 2 * H) },
      { since: T0 + 2 * H, count: BURST_MAX_PER_DAY },
    );
    expect(burstAllowed(wild, 'x', T0)).toBe(true);
    expect(withBurst(wild, 'x', T0)).toEqual({ recent: { x: [T0] }, day: { since: T0, count: 1 } });
    const near = logOf({ x: Array.from({ length: BURST_MAX_PER_FARM_PER_HOUR }, () => T0 + 30 * M) });
    expect(burstAllowed(near, 'x', T0)).toBe(false);
  });
});

describe('one burst', () => {
  interface Script {
    /** What each request gives, in order (null: nothing fresh in time); its time is set when it is asked. */
    readings: Array<((t: number) => Fix) | null>;
    /** How long each request takes. */
    takesMs?: number;
    stopAfter?: number;
    /** A shorter wait for the first request only. */
    firstFixTimeoutMs?: number;
  }

  function harness(script: Script, startState: TrackerState = EMPTY_TRACKER) {
    let clock = T0;
    let state = startState;
    let log: BurstLog = EMPTY_BURST_LOG;
    const asked: number[] = [];
    const judgedFixes: Fix[] = [];
    let reads = 0;
    const deps = {
      read: jest.fn(async (timeoutMs: number) => {
        asked.push(timeoutMs);
        const make = script.readings[reads];
        reads += 1;
        clock += Math.min(script.takesMs ?? 2 * S, timeoutMs);
        return make ? make(clock) : null;
      }),
      judge: jest.fn((fix: Fix) => {
        judgedFixes.push(fix);
        state = trackFix(state, fix, FARMS).state;
      }),
      stopped: jest.fn(() => script.stopAfter !== undefined && reads >= script.stopAfter),
      now: () => clock,
      ...(script.firstFixTimeoutMs === undefined ? {} : { firstFixTimeoutMs: script.firstFixTimeoutMs }),
    };
    const store = {
      tracker: () => state,
      bursts: () => log,
      saveBursts: jest.fn((next: BurstLog) => {
        log = next;
      }),
    };
    return { deps, store, asked, judgedFixes, state: () => state, log: () => log };
  }

  const trigger = (t: number) => vagueOnX(t, transition(SystemTransition.ENTER, GeofenceWatch.ARRIVAL));

  it('stops at the first sighting: the arrival starts there, not at the vague reading', async () => {
    const h = harness({ readings: [t => vagueOnX(t), t => sharpOnX(t), t => sharpOnX(t)] });
    const first = trigger(T0);
    h.deps.judge(first);
    const result = await burstAfter(first, FARMS, h.store, h.deps);
    expect(h.deps.read).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ reads: 2, sighted: true });
    expect(h.state().farms.x).toMatchObject({ phase: FarmPhase.ARRIVING, since: { at: T0 + 4 * S } });
    expect(h.log()).toEqual({ recent: { x: [T0] }, day: { since: T0, count: 1 } });
  });

  it('a sharp reading that does not see the farm ends it: the phone is not on it', async () => {
    const h = harness({ readings: [t => sharpFar(t), t => sharpOnX(t)] });
    const first = trigger(T0);
    h.deps.judge(first);
    expect(await burstAfter(first, FARMS, h.store, h.deps)).toMatchObject({ reads: 1, sighted: false });
  });

  it('nothing fresh in time (the system throttles a background app): one request, then what the transition gave', async () => {
    const h = harness({ readings: [null, t => sharpOnX(t)] });
    const first = trigger(T0);
    h.deps.judge(first);
    const before = h.state();
    expect(await burstAfter(first, FARMS, h.store, h.deps)).toMatchObject({ reads: 1, sighted: false, last: null });
    expect(h.state()).toBe(before);
  });

  it('a shorter first request when asked (the background): later ones wait as usual', async () => {
    const h = harness({
      readings: [t => vagueOnX(t), t => vagueOnX(t), null],
      takesMs: BURST_FIX_TIMEOUT_MS,
      firstFixTimeoutMs: 4 * S,
    });
    const first = trigger(T0);
    h.deps.judge(first);
    await burstAfter(first, FARMS, h.store, h.deps);
    expect(h.asked[0]).toBe(4 * S);
    expect(h.asked[1]).toBe(BURST_FIX_TIMEOUT_MS);
  });

  it('at most its readings', async () => {
    const h = harness({ readings: Array.from({ length: 10 }, () => (t: number) => vagueOnX(t)) });
    const first = trigger(T0);
    h.deps.judge(first);
    await burstAfter(first, FARMS, h.store, h.deps);
    expect(h.deps.read).toHaveBeenCalledTimes(BURST_MAX_FIXES);
  });

  it('at most its time: no request waits past the burst’s end', async () => {
    const h = harness({
      readings: Array.from({ length: 10 }, () => (t: number) => vagueOnX(t)),
      takesMs: BURST_FIX_TIMEOUT_MS,
    });
    const first = trigger(T0);
    h.deps.judge(first);
    await burstAfter(first, FARMS, h.store, h.deps);
    expect(h.asked.every(timeout => timeout <= BURST_FIX_TIMEOUT_MS)).toBe(true);
    expect(h.asked.reduce((sum, timeout) => sum + timeout, 0)).toBeLessThanOrEqual(BURST_MAX_MS);
  });

  it('a capture that begins (or a person who changes) stops it, and the reading that lands then is not judged', async () => {
    const h = harness({ readings: [t => vagueOnX(t), t => sharpOnX(t)], stopAfter: 1 });
    const first = trigger(T0);
    h.deps.judge(first);
    const result = await burstAfter(first, FARMS, h.store, h.deps);
    expect(h.deps.read).toHaveBeenCalledTimes(1);
    expect(h.judgedFixes).toEqual([first]);
    expect(result).toMatchObject({ reads: 1, sighted: false });
  });

  it('nothing to do: no request, nothing counted', async () => {
    const h = harness({ readings: [t => sharpOnX(t)] });
    const exit = vagueOnX(T0, transition(SystemTransition.EXIT, GeofenceWatch.ARRIVAL));
    h.deps.judge(exit);
    expect(await burstAfter(exit, FARMS, h.store, h.deps)).toBeNull();
    expect(h.deps.read).not.toHaveBeenCalled();
    expect(h.store.saveBursts).not.toHaveBeenCalled();
  });

  it('over its caps: no request', async () => {
    const h = harness({ readings: [t => sharpOnX(t)] });
    h.store.saveBursts({
      recent: { x: Array.from({ length: BURST_MAX_PER_FARM_PER_HOUR }, (_, i) => T0 - i * M) },
      day: null,
    });
    const first = trigger(T0);
    h.deps.judge(first);
    expect(await burstAfter(first, FARMS, h.store, h.deps)).toBeNull();
    expect(h.deps.read).not.toHaveBeenCalled();
  });

  it('already stopped before it starts (a capture under way): no request, nothing counted', async () => {
    const h = harness({ readings: [t => sharpOnX(t)], stopAfter: 0 });
    const first = trigger(T0);
    h.deps.judge(first);
    expect(await burstAfter(first, FARMS, h.store, h.deps)).toBeNull();
    expect(h.deps.read).not.toHaveBeenCalled();
    expect(h.store.saveBursts).not.toHaveBeenCalled();
  });
});
