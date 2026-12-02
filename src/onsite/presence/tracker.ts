/**
 * The farm-entry record's judgement, as a fold over the phone's readings:
 * each reading, with the farm catalog, gives the next state and the facts to
 * send («entered farm X at T», «left farm X at T»). Pure: the readings exist
 * only in memory, here and in whoever hands them in; neither the state nor
 * the events hold a position, an accuracy or a distance — only farm ids,
 * phases and times.
 *
 * Each farm is judged alone with `presenceOf` (the visit's rule, read for that
 * farm as if it were the visit's): on the farm (`d <= r + a`), in its doubtful
 * band (up to 250 m more), far, or nothing known (no usable reading: an
 * accuracy over 500 m, none, a position that cannot be one). The band is the
 * hysteresis: a reading in it never starts, confirms or ends anything.
 *
 * A fact is a statement about a person, so no fact is ever dated at a time no
 * reading supports:
 *
 * - **Arriving.** A sharp reading on the farm (accuracy within
 *   `ARRIVAL_MAX_ACCURACY_M`) starts an arrival. It becomes an entry when a
 *   later sharp reading, `ARRIVAL_DWELL_MS` or more after the first, is on the
 *   farm too, and the phone was seen on or near the farm without a gap longer
 *   than `PRESENCE_CONTINUITY_MS` — passing by is not an entry, and an arrival
 *   from yesterday is not confirmed today. The entry is dated when the arrival
 *   began. A far reading, the system's exit of the farm, or a gap cancels it.
 * - **Leaving.** A far reading ends a stay. It is dated when it was read only
 *   if the system reported the exit of that farm, or the phone was seen on or
 *   near the farm within `PRESENCE_CONTINUITY_MS` before; otherwise it is dated
 *   when the phone was last seen there («seen on the farm until»): the true
 *   time is unknown, and the contract has no field to say so. A reading on the
 *   farm after an unwatched gap ends the earlier stay the same way and starts a
 *   new arrival: nobody knows the phone stayed. When the system watches the
 *   departure circle (`watched`), silence while inside means still inside.
 * - **Flapping.** While the phone is seen continuously, no opposite event of
 *   one farm within `FLAP_WINDOW_MS` of the last one.
 * - **Time.** A reading dated at or before the last one taken is stale (the
 *   system delivered it late, or the clock went back): it changes nothing. A
 *   state dated more than `TRACKER_FUTURE_STATE_MS` after the reading came
 *   from a clock that ran ahead: it starts over.
 *
 * An event is a clue, not proof: the readings may lag or be hundreds of
 * metres off, and the phone that computes it can be fooled.
 */
import { PresenceKind } from '~/features/presence/types';
import { presenceOf } from '~/features/visits/presence';
import type { PresenceFarm } from '~/features/visits/presence';
import { FixStatus, PlaceStatus } from '~/features/visits/types';

/** How long a phone must be seen on a farm before it counts as having entered it (the phone's own rule). */
export const ARRIVAL_DWELL_MS = 2 * 60_000;

/** The least time between two opposite events of one farm, while the phone is seen continuously. */
export const FLAP_WINDOW_MS = 5 * 60_000;

/**
 * The longest gap between two readings that still counts as «seen all along».
 * Above the 10 min of the readings on screen (`PRESENCE_FIX_EVERY_MS`) and
 * the 2 min dwell, with room for a late reading.
 */
export const PRESENCE_CONTINUITY_MS = 15 * 60_000;

/**
 * The vaguest reading that may start or confirm an arrival. «Inside» is the
 * fact that can count against a person, so it needs a reading that can tell
 * inside from outside: 120 m is a little above the smallest farm radius
 * (`OM_MIN_RADIUS_M`, 100 m) and above what GPS and Wi-Fi give outdoors
 * (5–50 m), and below what a phone gives from cell towers alone (several
 * hundred metres to kilometres). Departures keep the 500 m cap of
 * `presenceOf`: being far is never what counts against anyone.
 */
export const ARRIVAL_MAX_ACCURACY_M = 120;

/** A state dated this far after a reading came from a clock that ran ahead (a late delivery is minutes). */
export const TRACKER_FUTURE_STATE_MS = 60 * 60_000;

/** What the system's geofence said when it delivered a reading. */
export enum SystemTransition {
  ENTER = 'enter',
  EXIT = 'exit',
  DWELL = 'dwell',
}

/** The system's transition and the farms whose geofences fired (company data, not a position). */
export interface SystemTrigger {
  transition: SystemTransition;
  farmIds: readonly string[];
}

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
  /** The system watches the departure circles (geofences with «all the time»): silence while inside is still inside. */
  watched?: boolean;
}

/**
 * The fact to keep and send: which farm, which way (the server's own
 * `PresenceKind`: `llegada`, `salida`), when. Nothing in it is a position.
 */
export interface PresenceEvent {
  farmId: string;
  kind: PresenceKind;
  /** Epoch milliseconds. */
  occurredAt: number;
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

export interface FarmMemory {
  phase: FarmPhase;
  /** Epoch milliseconds. */
  since: number;
  /** The last time a reading put the phone on or near the farm (epoch ms); `since` for a departure. */
  lastSeenAt: number;
}

export interface TrackerState {
  /** When the last reading taken was read; null before the first. */
  lastFixAt: number | null;
  farms: Readonly<Record<string, FarmMemory>>;
}

export const EMPTY_TRACKER: TrackerState = { lastFixAt: null, farms: {} };

/** What one reading says about one farm. */
enum Nearness {
  /** On the farm, sharp enough to start or confirm an arrival. */
  ON = 'on',
  /** On the farm or in its band, but not enough to start or confirm anything. */
  BAND = 'band',
  FAR = 'far',
  UNKNOWN = 'unknown',
}

function nearnessOf(fix: Fix, farm: PresenceFarm): Nearness {
  const fact = presenceOf(
    {
      status: FixStatus.OK,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracyM: fix.accuracyM,
    },
    [farm],
    farm.id,
  );
  switch (fact.place) {
    case PlaceStatus.ON_FARM:
      // `presenceOf` already refused a missing accuracy: here it is a number.
      return (fix.accuracyM ?? Infinity) <= ARRIVAL_MAX_ACCURACY_M
        ? Nearness.ON
        : Nearness.BAND;
    case PlaceStatus.NEAR:
      return Nearness.BAND;
    case PlaceStatus.FAR:
      return Nearness.FAR;
    default:
      return Nearness.UNKNOWN;
  }
}

interface Step {
  memory: FarmMemory | undefined;
  events: PresenceEvent[];
}

function systemSaid(
  fix: Fix,
  transition: SystemTransition,
  farmId: string,
): boolean {
  return (
    fix.trigger?.transition === transition &&
    fix.trigger.farmIds.includes(farmId)
  );
}

/** From no memory (or a forgotten one): only a sharp reading on the farm starts something. */
function fromNothing(nearness: Nearness, at: number): Step {
  return {
    memory:
      nearness === Nearness.ON
        ? { phase: FarmPhase.ARRIVING, since: at, lastSeenAt: at }
        : undefined,
    events: [],
  };
}

function departure(farmId: string, occurredAt: number): Step {
  return {
    memory: {
      phase: FarmPhase.LEFT,
      since: occurredAt,
      lastSeenAt: occurredAt,
    },
    events: [{ farmId, kind: PresenceKind.DEPARTURE, occurredAt }],
  };
}

function arriving(
  memory: FarmMemory,
  nearness: Nearness,
  farmId: string,
  fix: Fix,
): Step {
  const { at } = fix;
  // Not seen since too long ago: that arrival is over, and forgotten.
  if (at - memory.lastSeenAt > PRESENCE_CONTINUITY_MS) {
    return fromNothing(nearness, at);
  }
  if (
    nearness === Nearness.FAR ||
    systemSaid(fix, SystemTransition.EXIT, farmId)
  ) {
    return { memory: undefined, events: [] };
  }
  if (nearness === Nearness.UNKNOWN) return { memory, events: [] };
  if (nearness === Nearness.ON && at - memory.since >= ARRIVAL_DWELL_MS) {
    return {
      memory: { phase: FarmPhase.INSIDE, since: memory.since, lastSeenAt: at },
      events: [{ farmId, kind: PresenceKind.ARRIVAL, occurredAt: memory.since }],
    };
  }
  return { memory: { ...memory, lastSeenAt: at }, events: [] };
}

function inside(
  memory: FarmMemory,
  nearness: Nearness,
  farmId: string,
  fix: Fix,
): Step {
  const { at } = fix;
  if (nearness === Nearness.UNKNOWN) return { memory, events: [] };
  const continuous = at - memory.lastSeenAt <= PRESENCE_CONTINUITY_MS;
  if (nearness !== Nearness.FAR) {
    if (continuous || fix.watched) {
      return { memory: { ...memory, lastSeenAt: at }, events: [] };
    }
    // Nobody watched the gap: the stay ends when last seen; this reading starts anew.
    const ended = departure(farmId, memory.lastSeenAt);
    return {
      memory: fromNothing(nearness, at).memory ?? ended.memory,
      events: ended.events,
    };
  }
  if (systemSaid(fix, SystemTransition.EXIT, farmId)) {
    return departure(farmId, at);
  }
  if (!continuous) return departure(farmId, memory.lastSeenAt);
  if (at - memory.since < FLAP_WINDOW_MS) return { memory, events: [] };
  return departure(farmId, at);
}

/** The next memory of one farm (undefined: nothing to remember) and its events. */
function step(
  memory: FarmMemory | undefined,
  nearness: Nearness,
  farmId: string,
  fix: Fix,
): Step {
  if (!memory) return fromNothing(nearness, fix.at);
  switch (memory.phase) {
    case FarmPhase.ARRIVING:
      return arriving(memory, nearness, farmId, fix);
    case FarmPhase.INSIDE:
      return inside(memory, nearness, farmId, fix);
    case FarmPhase.LEFT:
      if (fix.at - memory.since < FLAP_WINDOW_MS) {
        return { memory, events: [] };
      }
      return fromNothing(nearness, fix.at);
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

/** The state after one reading, and the facts it makes. Never changes `state`. */
export function trackFix(
  state: TrackerState,
  fix: Fix,
  farms: readonly PresenceFarm[],
): { state: TrackerState; events: PresenceEvent[] } {
  const unchanged = { state, events: [] };
  if (!Number.isFinite(fix.at)) return unchanged;
  // A state from a clock that ran ahead would freeze the tracker until the clock caught up.
  const current =
    state.lastFixAt !== null &&
    state.lastFixAt - fix.at > TRACKER_FUTURE_STATE_MS
      ? EMPTY_TRACKER
      : state;
  if (current.lastFixAt !== null && fix.at <= current.lastFixAt) {
    return unchanged;
  }

  const next: Record<string, FarmMemory> = {};
  const events: PresenceEvent[] = [];
  // A farm no longer in the catalog is forgotten: it gets no state and no event.
  for (const farm of inOrder(farms)) {
    const result = step(
      current.farms[farm.id],
      nearnessOf(fix, farm),
      farm.id,
      fix,
    );
    if (result.memory) next[farm.id] = result.memory;
    events.push(...result.events);
  }
  return { state: { lastFixAt: fix.at, farms: next }, events };
}
