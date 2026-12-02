/**
 * The farm-entry record's judgement, as a fold over the phone's readings:
 * each reading, with the farm catalog, gives the next state and the facts to
 * send («entered farm X at T», «left farm X at T»). Pure: the readings exist
 * only in memory, here and in whoever hands them in; neither the state nor
 * the events hold a position, an accuracy or a distance.
 *
 * Each farm is judged alone with `presenceOf` (the visit's rule, read for that
 * farm as if it were the visit's): on the farm (`d <= r + a`), in its doubtful
 * band (up to 250 m more), far, or nothing known (no usable reading: an
 * accuracy over 500 m, none, a position that cannot be one). The band is the
 * hysteresis: a reading in it never starts, confirms or ends anything.
 *
 * - **Arriving.** A reading on the farm starts an arrival. It becomes an entry
 *   only when a later reading, `ARRIVAL_DWELL_MS` or more after the first, is
 *   on the farm too — passing by on the road is not an entry — and the entry
 *   is dated when the arrival began. A far reading in between cancels it.
 * - **Leaving.** A far reading ends a stay, dated when it was read.
 * - **Flapping.** No opposite event of one farm within `FLAP_WINDOW_MS` of the
 *   last one: a far reading that soon after an entry, or a reading on the farm
 *   that soon after a departure, is taken for noise and ignored.
 * - **Time.** A reading dated at or before the last one taken is stale (the
 *   system delivered it late, or the clock went back): it changes nothing.
 *
 * An event is a clue, not proof: the readings may lag or be hundreds of
 * metres off, and the phone that computes it can be fooled.
 */
import { PresenceKind } from '~/features/presence/types';
import { presenceOf } from '~/features/visits/presence';
import type { PresenceFarm } from '~/features/visits/presence';
import { FixStatus, PlaceStatus } from '~/features/visits/types';

/**
 * How long a phone must be seen on a farm before it counts as having entered
 * it: the server's `OM_ARRIVAL_DWELL_MINUTES` (the presence contract).
 */
export const ARRIVAL_DWELL_MS = 2 * 60_000;

/** The least time between two opposite events of one farm: anything closer is a flapping reading. */
export const FLAP_WINDOW_MS = 5 * 60_000;

/** One reading of the phone. Lives in memory only: never stored, logged or sent. */
export interface Fix {
  latitude: number;
  longitude: number;
  /** Metres; null when the system gave none. */
  accuracyM: number | null;
  /** When the phone took it, in epoch milliseconds. */
  at: number;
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
}

export interface TrackerState {
  /** When the last reading taken was read; null before the first. */
  lastFixAt: number | null;
  farms: Readonly<Record<string, FarmMemory>>;
}

export const EMPTY_TRACKER: TrackerState = { lastFixAt: null, farms: {} };

/** What one reading says about one farm. */
enum Nearness {
  ON = 'on',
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
      return Nearness.ON;
    case PlaceStatus.NEAR:
      return Nearness.BAND;
    case PlaceStatus.FAR:
      return Nearness.FAR;
    default:
      return Nearness.UNKNOWN;
  }
}

/** The next memory of one farm (undefined: nothing to remember) and the event, if any. */
function step(
  memory: FarmMemory | undefined,
  nearness: Nearness,
  farmId: string,
  at: number,
): { memory: FarmMemory | undefined; event: PresenceEvent | null } {
  const stay = { memory, event: null };
  if (nearness === Nearness.UNKNOWN) return stay;
  const arriving: FarmMemory = { phase: FarmPhase.ARRIVING, since: at };
  if (!memory) {
    return nearness === Nearness.ON ? { memory: arriving, event: null } : stay;
  }
  const elapsed = at - memory.since;
  switch (memory.phase) {
    case FarmPhase.ARRIVING:
      if (nearness === Nearness.FAR) return { memory: undefined, event: null };
      if (nearness === Nearness.ON && elapsed >= ARRIVAL_DWELL_MS) {
        return {
          memory: { phase: FarmPhase.INSIDE, since: memory.since },
          event: { farmId, kind: PresenceKind.ARRIVAL, occurredAt: memory.since },
        };
      }
      return stay;
    case FarmPhase.INSIDE:
      if (nearness !== Nearness.FAR || elapsed < FLAP_WINDOW_MS) return stay;
      return {
        memory: { phase: FarmPhase.LEFT, since: at },
        event: { farmId, kind: PresenceKind.DEPARTURE, occurredAt: at },
      };
    case FarmPhase.LEFT:
      if (elapsed < FLAP_WINDOW_MS) return stay;
      return {
        memory: nearness === Nearness.ON ? arriving : undefined,
        event: null,
      };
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
  if (state.lastFixAt !== null && fix.at <= state.lastFixAt) return unchanged;

  const next: Record<string, FarmMemory> = {};
  const events: PresenceEvent[] = [];
  // A farm no longer in the catalog is forgotten: it gets no state and no event.
  for (const farm of inOrder(farms)) {
    const result = step(
      state.farms[farm.id],
      nearnessOf(fix, farm),
      farm.id,
      fix.at,
    );
    if (result.memory) next[farm.id] = result.memory;
    if (result.event) events.push(result.event);
  }
  return { state: { lastFixAt: fix.at, farms: next }, events };
}
