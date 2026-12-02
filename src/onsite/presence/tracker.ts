/**
 * The farm-entry record's judgement, as a fold over the phone's readings:
 * each reading, with the farm catalog, gives the next state and the facts to
 * send («entered farm X at T», «left farm X at T»). Pure: the readings exist
 * only in memory, here and in whoever hands them in; neither the state nor
 * the events hold a position, an accuracy or a distance — only farm ids,
 * phases, times, the watch epoch and the clock signals of the readings.
 *
 * **The record may be incomplete, but it never states a time that has no
 * evidence behind it.**
 *
 * - **Sightings.** Only a sharp reading inside the farm's radius
 *   (`ARRIVAL_MAX_ACCURACY_M` or better, and within `r` itself) is a
 *   sighting. Only sightings start, confirm or extend anything; a reading in
 *   the doubtful band, or between `r` and `r + accuracy`, never does. A far
 *   reading (`presenceOf`'s FAR, with its hysteresis) ends; nothing known
 *   changes nothing.
 * - **Arriving.** A sighting starts an arrival; a later sighting
 *   `ARRIVAL_DWELL_MS` or more after the first confirms it, if no gap longer
 *   than `PRESENCE_CONTINUITY_MS` lies between sightings. The entry is dated at
 *   the first sighting, with that reading's clock signals (and `mocked` if any
 *   of the arrival's readings was). A far reading, the system's exit of the
 *   farm, or a gap cancels it.
 * - **Leaving.** A departure is never withheld (an open stay would be read as
 *   "never left") and never dated later than the evidence:
 *   - the system's exit of the farm's inner circle (its radius), under an
 *     unbroken watch (`watchEpoch` unchanged since the farm was last seen and
 *     its circles registered, the same boot, and no more than
 *     `PRESENCE_WATCHED_SILENCE_MAX_MS` after that sighting), is the observed
 *     crossing: dated then, `exitObserved`; it waits `FLAP_WINDOW_MS` for a
 *     re-entry that cancels it;
 *   - anything else — a far reading, the outer circle's exit, any exit under a
 *     broken or new watch (the initial EXIT a re-registration fires for a phone
 *     already outside), a sighting after a gap nobody watched, sign-out, a farm
 *     leaving the catalog — dates it at the last sighting («visto por última
 *     vez»), `exitObserved` false, except a sharp far reading within
 *     `FOREGROUND_EXIT_WINDOW_MS` of that sighting, which is observed.
 * - **Flapping.** While the phone is seen continuously, no opposite event of
 *   one farm within `FLAP_WINDOW_MS` of the last one.
 * - **Watched silence.** Between two sightings, or a sighting and an exit, a
 *   silence counts only under an unbroken watch, and never for more than
 *   `PRESENCE_WATCHED_SILENCE_MAX_MS`: the system can miss an alert, or stop
 *   watching where nothing here can see it.
 * - **Time.** A reading dated at or before the last one taken is stale: it
 *   changes nothing; so is one taken earlier on the monotonic clock of the
 *   same boot (a transition delivered late), whatever its date. A state dated
 *   more than `TRACKER_FUTURE_STATE_MS` after the reading came from a clock
 *   that ran ahead: its stays are closed at the latest of their times not
 *   after the reading, and it starts over.
 *
 * An event is a clue, not proof: the readings may lag or be hundreds of
 * metres off, and the phone that computes it can be fooled.
 */
import { PresenceKind } from '~/features/presence/types';
import { presenceOf } from '~/features/visits/presence';
import type { PresenceFarm } from '~/features/visits/presence';
import { FixStatus, PlaceStatus } from '~/features/visits/types';
import { GeofenceWatch } from '../../platform/geofences';

/** How long a phone must be seen on a farm before it counts as having entered it (the phone's own rule). */
export const ARRIVAL_DWELL_MS = 2 * 60_000;

/** The least time between two opposite events of one farm, while the phone is seen continuously. */
export const FLAP_WINDOW_MS = 5 * 60_000;

/**
 * The longest gap between two sightings that still counts as «seen all
 * along». Above the 10 min of the readings on screen (`PRESENCE_FIX_EVERY_MS`)
 * and the 2 min dwell, with room for a late reading.
 */
export const PRESENCE_CONTINUITY_MS = 15 * 60_000;

/**
 * A sharp far reading this soon after the last sighting saw the phone leave:
 * the exit lies between the two, so the departure (dated at the sighting) is
 * observed. Longer than the gap between two readings taken back to back,
 * shorter than anything that could hide a stay.
 */
export const FOREGROUND_EXIT_WINDOW_MS = 2 * 60_000;

/**
 * The vaguest reading that is a sighting. «Inside» is the fact that can count
 * against a person, so it needs a reading that can tell inside from outside:
 * 120 m is a little above the smallest farm radius (`OM_MIN_RADIUS_M`, 100 m)
 * and above what GPS and Wi-Fi give outdoors (5–50 m), and below what a phone
 * gives from cell towers alone (several hundred metres to kilometres).
 * Departures keep the 500 m cap of `presenceOf`.
 */
export const ARRIVAL_MAX_ACCURACY_M = 120;

/** A state dated this far after a reading came from a clock that ran ahead (a late delivery is minutes). */
export const TRACKER_FUTURE_STATE_MS = 60 * 60_000;

/**
 * The longest silence an unbroken watch stands for: past it, a sighting or an
 * exit no longer bridges from the last sighting, and the stay closes there
 * («visto por última vez», `exitObserved` false). The system's alerts are
 * best effort (late or missed without Wi-Fi, as at rural farms), so this
 * bounds what a missed one can hide. Set by the owner: 12 h covers a guard's
 * shift; the inner-exit miss rate measured at the farms (Appendix B) may
 * lower it.
 */
export const PRESENCE_WATCHED_SILENCE_MAX_MS = 12 * 60 * 60_000;

/** What the system's geofence said when it delivered a reading. */
export enum SystemTransition {
  ENTER = 'enter',
  EXIT = 'exit',
  DWELL = 'dwell',
}

/** One circle whose geofence fired: a farm and which of its circles (company data, not a position). */
export interface SystemCircle {
  farmId: string;
  watch: GeofenceWatch;
}

export interface SystemTrigger {
  transition: SystemTransition;
  circles: readonly SystemCircle[];
}

/** The clock and simulation signals of one reading, taken at the reading itself. Null when unknown. */
export interface ReadingSignals {
  /** The system marked the position as simulated. */
  mocked: boolean | null;
  /** The phone's monotonic clock (ms since boot) at the reading's own time. */
  elapsedMs: number | null;
  bootCount: number | null;
  /** The phone keeps its time automatically. */
  autoTime: boolean | null;
}

export const UNKNOWN_SIGNALS: ReadingSignals = {
  mocked: null,
  elapsedMs: null,
  bootCount: null,
  autoTime: null,
};

/** One reading of the phone. Lives in memory only: never stored, logged or sent. */
export interface Fix {
  latitude: number;
  longitude: number;
  /** Metres; null when the system gave none. */
  accuracyM: number | null;
  /** When the phone took it, in epoch milliseconds. */
  at: number;
  /** The geofence transition that delivered it; absent for a reading the app asked for. */
  trigger?: SystemTrigger;
  /**
   * The trusted native watch epoch when the reading came (`KlimaGeofences`):
   * it moves on every registration from nothing, reboot, location toggle,
   * clear, transition delivered or lost job. Absent when the system watches
   * nothing, or the process has not registered the circles itself yet.
   */
  watchEpoch?: number;
  signals?: ReadingSignals;
}

/** A fact to keep and send: which farm, which way, when, how it is known. Nothing in it is a position. */
export interface PresenceEvent {
  farmId: string;
  kind: PresenceKind;
  /** Epoch milliseconds. */
  occurredAt: number;
  /** For a departure: true when the exit was seen, false when it is the last sighting. Null for an arrival. */
  exitObserved: boolean | null;
  /** The signals of the reading that set `occurredAt` (`mocked`: of any reading behind the fact). */
  signals: ReadingSignals;
}

/** Where the tracker stands with one farm. A farm it has nothing to remember about is not in the state. */
export enum FarmPhase {
  /** Seen on the farm since `since`; not an entry yet. */
  ARRIVING = 'arriving',
  /** Entered at `since`. */
  INSIDE = 'inside',
  /** Left at `since`: kept while a new arrival would be flapping. */
  LEFT = 'left',
}

/** A moment the tracker remembers, with the signals of the reading behind it. */
export interface Moment {
  at: number;
  signals: ReadingSignals;
}

export interface FarmMemory {
  phase: FarmPhase;
  /** ARRIVING: the first sighting; INSIDE: the entry; LEFT: the departure. */
  since: Moment;
  /** The last sighting. */
  lastSeen: Moment;
  /** Some reading behind the arrival was marked simulated. */
  mockedAny: boolean;
  /** INSIDE: the watch epoch its circles were registered under, right after a sighting; null when not watched. */
  watchEpoch: number | null;
  /** INSIDE: the inner circle's exit seen under the watch, waiting out the flap window. */
  exited: Moment | null;
}

export interface TrackerState {
  /** When the last reading taken was read; null before the first. */
  lastFixAt: number | null;
  /** That reading's signals: its monotonic clock tells a late delivery from a clock that went back. */
  lastFixSignals: ReadingSignals | null;
  farms: Readonly<Record<string, FarmMemory>>;
}

export const EMPTY_TRACKER: TrackerState = {
  lastFixAt: null,
  lastFixSignals: null,
  farms: {},
};

/** What one reading says about one farm. */
enum Nearness {
  /** A sighting: sharp, and inside the radius. */
  SEEN = 'seen',
  /** On or near the farm, but not enough to start, confirm or extend anything. */
  BAND = 'band',
  FAR = 'far',
  UNKNOWN = 'unknown',
}

function placeOf(fix: Fix, farm: PresenceFarm, accuracyM: number | null) {
  return presenceOf(
    {
      status: FixStatus.OK,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracyM,
    },
    [farm],
    farm.id,
  ).place;
}

/** Sharp enough to be a sighting (`ARRIVAL_MAX_ACCURACY_M` or better). */
export function isSharp(fix: Fix): boolean {
  return (fix.accuracyM ?? Infinity) <= ARRIVAL_MAX_ACCURACY_M;
}

function nearnessOf(fix: Fix, farm: PresenceFarm): Nearness {
  const place = placeOf(fix, farm, fix.accuracyM);
  switch (place) {
    case PlaceStatus.ON_FARM:
    case PlaceStatus.NEAR: {
      // Inside the radius itself: the same rule with no accuracy added.
      const insideRadius = placeOf(fix, farm, 0) === PlaceStatus.ON_FARM;
      return isSharp(fix) && insideRadius ? Nearness.SEEN : Nearness.BAND;
    }
    case PlaceStatus.FAR:
      return Nearness.FAR;
    default:
      return Nearness.UNKNOWN;
  }
}

/** `fix` is a sighting of `farm`: sharp, and inside its radius — what starts, confirms or extends. */
export function sightedBy(fix: Fix, farm: PresenceFarm): boolean {
  return nearnessOf(fix, farm) === Nearness.SEEN;
}

/** `fix` puts the phone on or near `farm`, too vaguely to say it is inside: a sharper reading could. */
export function vaguelyNear(fix: Fix, farm: PresenceFarm): boolean {
  return nearnessOf(fix, farm) === Nearness.BAND && !isSharp(fix);
}

function signalsOf(fix: Fix): ReadingSignals {
  return fix.signals ?? UNKNOWN_SIGNALS;
}

function momentOf(fix: Fix): Moment {
  return { at: fix.at, signals: signalsOf(fix) };
}

/** The signals of a fact: the moment's, `mocked` if any reading behind it was. */
function signalsWith(moment: Moment, ...mocked: Array<boolean | null>): ReadingSignals {
  const any = [moment.signals.mocked, ...mocked].some(flag => flag === true);
  const known = [moment.signals.mocked, ...mocked].some(flag => flag !== null);
  return { ...moment.signals, mocked: any ? true : known ? false : null };
}

interface Step {
  memory: FarmMemory | undefined;
  events: PresenceEvent[];
}

function systemSaid(
  fix: Fix,
  transition: SystemTransition,
  farmId: string,
  watch?: GeofenceWatch,
): boolean {
  return (
    fix.trigger?.transition === transition &&
    fix.trigger.circles.some(
      circle =>
        circle.farmId === farmId && (watch === undefined || circle.watch === watch),
    )
  );
}

/** Both boots are known and differ: the phone restarted, whatever the epoch says. */
function rebooted(before: ReadingSignals, now: ReadingSignals): boolean {
  return before.bootCount !== null && now.bootCount !== null && before.bootCount !== now.bootCount;
}

/**
 * The watch of this farm is unbroken: its circles registered under the epoch
 * this reading came with, in the same boot, and the silence since the last
 * sighting no longer than `PRESENCE_WATCHED_SILENCE_MAX_MS`.
 */
function watched(memory: FarmMemory, fix: Fix): boolean {
  return (
    memory.watchEpoch !== null &&
    fix.watchEpoch !== undefined &&
    memory.watchEpoch === fix.watchEpoch &&
    fix.at - memory.lastSeen.at <= PRESENCE_WATCHED_SILENCE_MAX_MS &&
    !rebooted(memory.lastSeen.signals, signalsOf(fix))
  );
}

/** Taken before the last reading on the monotonic clock of the same boot: a late delivery, not a clock that went back. */
function takenBefore(last: ReadingSignals | null, fix: Fix): boolean {
  const now = signalsOf(fix);
  return (
    last !== null &&
    last.bootCount !== null &&
    last.bootCount === now.bootCount &&
    last.elapsedMs !== null &&
    now.elapsedMs !== null &&
    now.elapsedMs < last.elapsedMs
  );
}

/** From no memory (or a forgotten one): only a sighting starts something. */
function fromNothing(nearness: Nearness, fix: Fix): Step {
  if (nearness !== Nearness.SEEN) return { memory: undefined, events: [] };
  const moment = momentOf(fix);
  return {
    memory: {
      phase: FarmPhase.ARRIVING,
      since: moment,
      lastSeen: moment,
      mockedAny: moment.signals.mocked === true,
      watchEpoch: null,
      exited: null,
    },
    events: [],
  };
}

/** The departure of an entered farm, dated at `when`; the memory becomes LEFT. */
function departure(
  farmId: string,
  when: Moment,
  exitObserved: boolean,
  closing: ReadingSignals = UNKNOWN_SIGNALS,
): Step {
  return {
    memory: {
      phase: FarmPhase.LEFT,
      since: when,
      lastSeen: when,
      mockedAny: false,
      watchEpoch: null,
      exited: null,
    },
    events: [
      {
        farmId,
        kind: PresenceKind.DEPARTURE,
        occurredAt: when.at,
        exitObserved,
        signals: signalsWith(when, closing.mocked),
      },
    ],
  };
}

/** Closes an entered farm with what is known: its observed exit, else its last sighting. */
function close(farmId: string, memory: FarmMemory, closing?: ReadingSignals): Step {
  return memory.exited
    ? departure(farmId, memory.exited, true, closing)
    : departure(farmId, memory.lastSeen, false, closing);
}

/** A step, then whatever the same reading starts once that step is done. */
function then(first: Step, next: (memory: FarmMemory | undefined) => Step): Step {
  const second = next(first.memory);
  return { memory: second.memory, events: [...first.events, ...second.events] };
}

function arriving(memory: FarmMemory, nearness: Nearness, farmId: string, fix: Fix): Step {
  const { at } = fix;
  // Not seen since too long ago: that arrival is over, and forgotten.
  if (at - memory.lastSeen.at > PRESENCE_CONTINUITY_MS) {
    return fromNothing(nearness, fix);
  }
  if (nearness === Nearness.FAR || systemSaid(fix, SystemTransition.EXIT, farmId)) {
    return { memory: undefined, events: [] };
  }
  if (nearness !== Nearness.SEEN) return { memory, events: [] };
  const mockedAny = memory.mockedAny || signalsOf(fix).mocked === true;
  if (at - memory.since.at >= ARRIVAL_DWELL_MS) {
    return {
      memory: {
        phase: FarmPhase.INSIDE,
        since: memory.since,
        lastSeen: momentOf(fix),
        mockedAny,
        watchEpoch: null,
        exited: null,
      },
      events: [
        {
          farmId,
          kind: PresenceKind.ARRIVAL,
          occurredAt: memory.since.at,
          exitObserved: null,
          signals: {
            ...memory.since.signals,
            mocked: mockedAny ? true : memory.since.signals.mocked,
          },
        },
      ],
    };
  }
  return { memory: { ...memory, lastSeen: momentOf(fix), mockedAny }, events: [] };
}

function insideWithExit(
  memory: FarmMemory & { exited: Moment },
  nearness: Nearness,
  farmId: string,
  fix: Fix,
): Step {
  const { at } = fix;
  const withinFlap = at - memory.exited.at < FLAP_WINDOW_MS;
  const back =
    nearness === Nearness.SEEN ||
    (watched(memory, fix) && systemSaid(fix, SystemTransition.ENTER, farmId, GeofenceWatch.INNER));
  if (withinFlap && back) {
    // Back in before the flap window: no departure.
    return {
      memory: {
        ...memory,
        exited: null,
        lastSeen: nearness === Nearness.SEEN ? momentOf(fix) : memory.lastSeen,
      },
      events: [],
    };
  }
  if (withinFlap && nearness !== Nearness.FAR && !systemSaid(fix, SystemTransition.EXIT, farmId, GeofenceWatch.OUTER)) {
    return { memory, events: [] };
  }
  // The exit stands: the departure is when the system saw it; the reading is judged again after it.
  return then(close(farmId, memory, signalsOf(fix)), left => (left ? leftStep(left, nearness, fix) : { memory: undefined, events: [] }));
}

function inside(memory: FarmMemory, nearness: Nearness, farmId: string, fix: Fix): Step {
  if (memory.exited) {
    return insideWithExit({ ...memory, exited: memory.exited }, nearness, farmId, fix);
  }
  const { at } = fix;
  const isWatched = watched(memory, fix);
  const exitInner = systemSaid(fix, SystemTransition.EXIT, farmId, GeofenceWatch.INNER);
  const exitAny = systemSaid(fix, SystemTransition.EXIT, farmId);
  if (exitAny && nearness !== Nearness.SEEN) {
    if (exitInner && isWatched) {
      // The observed crossing: kept, waiting out the flap window for a re-entry.
      return { memory: { ...memory, exited: momentOf(fix) }, events: [] };
    }
    // An exit under a broken or new watch (a re-registration's initial EXIT), or the outer circle's:
    // the phone is out, but when it left is not known.
    return departure(farmId, memory.lastSeen, false, signalsOf(fix));
  }
  const gap = at - memory.lastSeen.at;
  const continuous = gap <= PRESENCE_CONTINUITY_MS;
  if (nearness === Nearness.SEEN) {
    if (continuous || isWatched) {
      return { memory: { ...memory, lastSeen: momentOf(fix) }, events: [] };
    }
    // Nobody watched the gap: the stay ends at its last sighting; this one starts anew.
    return then(departure(farmId, memory.lastSeen, false, signalsOf(fix)), () => fromNothing(nearness, fix));
  }
  if (nearness !== Nearness.FAR) return { memory, events: [] };
  if (continuous && at - memory.since.at < FLAP_WINDOW_MS) return { memory, events: [] };
  return departure(farmId, memory.lastSeen, isSharp(fix) && gap <= FOREGROUND_EXIT_WINDOW_MS, signalsOf(fix));
}

function leftStep(memory: FarmMemory, nearness: Nearness, fix: Fix): Step {
  if (fix.at - memory.since.at < FLAP_WINDOW_MS) return { memory, events: [] };
  return fromNothing(nearness, fix);
}

/** The next memory of one farm (undefined: nothing to remember) and its events. */
function step(memory: FarmMemory | undefined, nearness: Nearness, farmId: string, fix: Fix): Step {
  if (!memory) return fromNothing(nearness, fix);
  switch (memory.phase) {
    case FarmPhase.ARRIVING:
      return arriving(memory, nearness, farmId, fix);
    case FarmPhase.INSIDE:
      return inside(memory, nearness, farmId, fix);
    case FarmPhase.LEFT:
      return leftStep(memory, nearness, fix);
  }
}

/** Farms in a fixed order (code, then id), so one reading's events come out the same whatever the catalog's order. */
function inOrder(farms: readonly PresenceFarm[]): PresenceFarm[] {
  return [...farms].sort((x, y) => {
    if (x.code !== y.code) return x.code < y.code ? -1 : 1;
    if (x.id !== y.id) return x.id < y.id ? -1 : 1;
    return 0;
  });
}

/** The departures that close every entered farm of `state` (sign-out): observed exits, else last sightings. */
export function closeStays(state: TrackerState): PresenceEvent[] {
  return Object.keys(state.farms)
    .sort()
    .flatMap(farmId => {
      const memory = state.farms[farmId];
      return memory.phase === FarmPhase.INSIDE ? close(farmId, memory).events : [];
    });
}

/** A clock that ran ahead and came back: each stay closes at the latest of its times not after `at`. */
function closeFromTheFuture(state: TrackerState, at: number): PresenceEvent[] {
  return Object.keys(state.farms)
    .sort()
    .flatMap(farmId => {
      const memory = state.farms[farmId];
      if (memory.phase !== FarmPhase.INSIDE) return [];
      if (memory.exited && memory.exited.at <= at) {
        return departure(farmId, memory.exited, true).events;
      }
      const when = [memory.lastSeen, memory.since].find(moment => moment.at <= at) ?? memory.since;
      return departure(farmId, when, false).events;
    });
}

/** The state after one reading, and the facts it makes. Never changes `state`. */
export function trackFix(
  state: TrackerState,
  fix: Fix,
  farms: readonly PresenceFarm[],
): { state: TrackerState; events: PresenceEvent[] } {
  const unchanged = { state, events: [] };
  if (!Number.isFinite(fix.at) || takenBefore(state.lastFixSignals, fix)) {
    return unchanged;
  }
  const fromTheFuture =
    state.lastFixAt !== null && state.lastFixAt - fix.at > TRACKER_FUTURE_STATE_MS;
  const events: PresenceEvent[] = fromTheFuture ? closeFromTheFuture(state, fix.at) : [];
  const current = fromTheFuture ? EMPTY_TRACKER : state;
  if (current.lastFixAt !== null && fix.at <= current.lastFixAt) return unchanged;

  const next: Record<string, FarmMemory> = {};
  const inCatalog = new Set(farms.map(farm => farm.id));
  // A farm that left the catalog: a stay on it is closed, anything else forgotten.
  for (const farmId of Object.keys(current.farms).sort()) {
    const memory = current.farms[farmId];
    if (!inCatalog.has(farmId) && memory.phase === FarmPhase.INSIDE) {
      events.push(...close(farmId, memory).events);
    }
  }
  for (const farm of inOrder(farms)) {
    const result = step(current.farms[farm.id], nearnessOf(fix, farm), farm.id, fix);
    if (result.memory) next[farm.id] = result.memory;
    events.push(...result.events);
  }
  return {
    state: { lastFixAt: fix.at, lastFixSignals: signalsOf(fix), farms: next },
    events,
  };
}

/**
 * What time alone settles, without a reading (each run of the app or of a
 * transition): an inner exit past its flap window becomes the departure, and
 * an arrival or a departure no longer worth remembering is forgotten — so
 * «passed by farm X at T» does not stay on the phone for days.
 */
export function settleTracker(
  state: TrackerState,
  now: number,
): { state: TrackerState; events: PresenceEvent[] } {
  const next: Record<string, FarmMemory> = {};
  const events: PresenceEvent[] = [];
  for (const farmId of Object.keys(state.farms).sort()) {
    const memory = state.farms[farmId];
    if (memory.phase === FarmPhase.INSIDE) {
      if (memory.exited && now - memory.exited.at >= FLAP_WINDOW_MS) {
        const closed = close(farmId, memory);
        events.push(...closed.events);
        if (closed.memory) next[farmId] = closed.memory;
      } else {
        next[farmId] = memory;
      }
      continue;
    }
    const age = now - (memory.phase === FarmPhase.ARRIVING ? memory.lastSeen.at : memory.since.at);
    const window = memory.phase === FarmPhase.ARRIVING ? PRESENCE_CONTINUITY_MS : FLAP_WINDOW_MS;
    if (age >= 0 && age <= window) next[farmId] = memory;
  }
  return { state: { ...state, farms: next }, events };
}

/**
 * The geofences were registered under `epoch` right after the reading at
 * `sightedAt`: the entered farms that reading saw (and that the plan covers)
 * are watched from now on. A farm not seen by that reading keeps its old
 * epoch: a later exit under the new one is not trusted for it.
 */
export function confirmWatch(
  state: TrackerState,
  farmIds: readonly string[],
  epoch: number,
  sightedAt: number,
): TrackerState {
  const covered = new Set(farmIds);
  const farms: Record<string, FarmMemory> = { ...state.farms };
  for (const farmId of Object.keys(farms)) {
    const memory = farms[farmId];
    if (
      covered.has(farmId) &&
      memory.phase === FarmPhase.INSIDE &&
      memory.lastSeen.at === sightedAt
    ) {
      farms[farmId] = { ...memory, watchEpoch: epoch };
    }
  }
  return { ...state, farms };
}
