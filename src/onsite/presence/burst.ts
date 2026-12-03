/**
 * The arrival burst: a few precise readings, asked for only when the phone
 * has just come to a farm and what it has is too vague to say it is inside.
 *
 * - **When.** Only after the system's geofence said ENTER or DWELL for a farm's
 *   arrival circle, or ENTER for an entered farm's inner circle, with a
 *   reading that is not a sighting of that farm; or after a reading taken on
 *   screen that lands on or near a farm not entered, too vague to say
 *   (`vaguelyNear`). Never on a timer, never away from the farms, never after
 *   an exit.
 * - **How much.** At most `BURST_MAX_FIXES` readings within `BURST_MAX_MS`,
 *   each waiting at most `BURST_FIX_TIMEOUT_MS`; it stops at the first
 *   sighting of the farm (the tracker then has what it needs), at the first
 *   sharp reading that does not see it (the phone is not on it), at the first
 *   request that brings nothing fresh in time (what the transition gave is all
 *   there is), and as soon as a capture starts or the person changes.
 *   Confirming an arrival needs a second sighting `ARRIVAL_DWELL_MS` later:
 *   that comes from the next trigger (the system's DWELL), never from keeping
 *   the GPS on in between.
 * - **How often.** At most `BURST_MAX_PER_FARM_PER_HOUR` bursts per farm and
 *   `BURST_MAX_PER_DAY` in all, counted from when each started (`BurstLog`,
 *   kept with the tracker: a farm's times for the last hour only, then a bare
 *   count for the day). An edge crossed back and forth, or a home next
 *   to a farm, cannot keep the GPS on.
 * - **Evidence.** Every reading goes through the tracker like any other, with
 *   the same thresholds and the same watch rules: a burst brings better
 *   readings, never a softer rule. A reading lives in memory only, for the
 *   length of its judgement.
 */
import type { PresenceFarm } from '~/features/visits/presence';
import { GeofenceWatch } from '../../platform/geofences';
import {
  FarmPhase,
  isSharp,
  sightedBy,
  SystemTransition,
  vaguelyNear,
} from './tracker';
import type { Fix, TrackerState } from './tracker';

/*
 * The caps. Starting values, to be tuned with the device checks of Appendix B
 * (B118–B122: the drain over a day with the circles registered, the drain per
 * burst, the arrival rate with and without it, the makers' battery savers, and
 * the burst on screen on an iPhone).
 */

/** Readings in one burst. A first fix often comes vague while the GPS warms up; the third is the last try. */
export const BURST_MAX_FIXES = 3;

/**
 * How long one burst may keep asking, in all. A GPS that has a recent fix (or
 * the network's help) gives a sharp one in 1–5 s; 12 s covers a slow one and
 * keeps the whole transition inside its job (`BACKGROUND_TASK_DEADLINE_MS`).
 */
export const BURST_MAX_MS = 12_000;

/** How long one request may wait. Shorter than the burst, so a second try fits. */
export const BURST_FIX_TIMEOUT_MS = 8_000;

/**
 * The first request's wait in a transition's job, shorter than the rest: with
 * the app closed Android gives a fresh fix only a few times an hour, so the
 * first request is often the one that brings nothing, and a long wait for it
 * would eat the job's time before the plan and the sync.
 */
export const BURST_BACKGROUND_FIRST_FIX_TIMEOUT_MS = 4_000;

/** How old a reading the system already has may be and still count as fresh. */
export const BURST_FIX_MAX_AGE_MS = 0;

/** Bursts per farm in any hour: its ENTER, its DWELL, and one more. */
export const BURST_MAX_PER_FARM_PER_HOUR = 3;

/** Bursts in any day, every farm together (a phone between two farms, or an edge crossed all day). */
export const BURST_MAX_PER_DAY = 12;

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * What the caps need, and no more. Per-farm times are kept for the last hour
 * only (the hourly cap), so no trail of where the person was outlives it; past
 * the hour there is a bare count for the day, with no farm in it.
 */
export interface BurstLog {
  /** When each farm's bursts started (epoch ms), the last hour only. */
  readonly recent: Readonly<Record<string, readonly number[]>>;
  /** The day's count, every farm together: the window opens at the first burst and lasts a day. */
  readonly day: { readonly since: number; readonly count: number } | null;
}

export const EMPTY_BURST_LOG: BurstLog = { recent: {}, day: null };

/** Whether a kept time is still to be counted: within the hour, or at most an hour ahead of a clock set back. */
function counts(at: number, now: number): boolean {
  return at > now - HOUR_MS && at <= now + HOUR_MS;
}

/** The day's count at `now`; none once its window ended or when it starts ahead of the clock by over an hour. */
function dayCount(log: BurstLog, now: number): number {
  const { day } = log;
  if (!day || day.since > now + HOUR_MS || now - day.since >= DAY_MS) return 0;
  return day.count;
}

const ARRIVAL_TRIGGERS: ReadonlySet<SystemTransition> = new Set([
  SystemTransition.ENTER,
  SystemTransition.DWELL,
]);

/** The circle a trigger may come from: a farm's arrival circle, or an entered farm's inner one (a return). */
function triggersBurst(watch: GeofenceWatch, transition: SystemTransition): boolean {
  if (watch === GeofenceWatch.ARRIVAL) return ARRIVAL_TRIGGERS.has(transition);
  return watch === GeofenceWatch.INNER && transition === SystemTransition.ENTER;
}

/**
 * The farm a burst is for, once `fix` was judged into `state`; null when
 * there is none (see the file's comment for when there is).
 */
export function burstFarmOf(
  fix: Fix,
  farms: readonly PresenceFarm[],
  state: TrackerState,
): PresenceFarm | null {
  const { trigger } = fix;
  if (trigger) {
    for (const circle of trigger.circles) {
      if (!triggersBurst(circle.watch, trigger.transition)) continue;
      const farm = farms.find(candidate => candidate.id === circle.farmId);
      if (farm && !sightedBy(fix, farm)) return farm;
    }
    return null;
  }
  return (
    farms.find(
      farm =>
        vaguelyNear(fix, farm) && state.farms[farm.id]?.phase !== FarmPhase.INSIDE,
    ) ?? null
  );
}

/** Whether a burst for `farmId` fits in its caps at `now`. */
export function burstAllowed(log: BurstLog, farmId: string, now: number): boolean {
  const mine = (log.recent[farmId] ?? []).filter(at => counts(at, now));
  return mine.length < BURST_MAX_PER_FARM_PER_HOUR && dayCount(log, now) < BURST_MAX_PER_DAY;
}

/** `log` with a burst for `farmId` started at `now`, and no farm's time older than an hour. */
export function withBurst(log: BurstLog, farmId: string, now: number): BurstLog {
  const recent: Record<string, readonly number[]> = {};
  for (const [id, times] of Object.entries(log.recent)) {
    const kept = times.filter(at => counts(at, now));
    if (kept.length > 0) recent[id] = kept;
  }
  recent[farmId] = [...(recent[farmId] ?? []), now];
  const count = dayCount(log, now);
  return {
    recent,
    day: count === 0 || !log.day ? { since: now, count: 1 } : { since: log.day.since, count: count + 1 },
  };
}

/** What a burst needs from where it runs (the app on screen, or a transition's job). */
export interface BurstDeps {
  /** One fresh precise reading, with its signals and watch epoch, within `timeoutMs`; null when none came. */
  read(timeoutMs: number): Promise<Fix | null>;
  /** A shorter wait for the first request only, when its caller knows it may come up empty. */
  firstFixTimeoutMs?: number;
  /** Judges one reading with the tracker and keeps what it gives. */
  judge(fix: Fix): void;
  /** Whether to stop now: a capture started, the person changed, or the record was turned off. */
  stopped(): boolean;
  now(): number;
}

/** Where the burst keeps its counts (the person's store). */
export interface BurstStore {
  tracker(): TrackerState;
  bursts(): BurstLog;
  saveBursts(log: BurstLog): void;
}

export interface BurstResult {
  /** Requests made. */
  reads: number;
  /** The last reading judged: the latest the phone has, for the geofences that follow. */
  last: Fix | null;
  /** A reading saw the farm. */
  sighted: boolean;
}

async function runBurst(deps: BurstDeps, farm: PresenceFarm): Promise<BurstResult> {
  const start = deps.now();
  let reads = 0;
  let last: Fix | null = null;
  while (reads < BURST_MAX_FIXES) {
    const remaining = BURST_MAX_MS - (deps.now() - start);
    if (remaining <= 0 || deps.stopped()) break;
    reads += 1;
    const first = reads === 1 ? (deps.firstFixTimeoutMs ?? BURST_FIX_TIMEOUT_MS) : BURST_FIX_TIMEOUT_MS;
    const fix = await deps.read(Math.min(first, BURST_FIX_TIMEOUT_MS, remaining));
    // Nothing fresh in time: asking again would only keep the GPS on.
    if (!fix || deps.stopped()) break;
    deps.judge(fix);
    last = fix;
    if (sightedBy(fix, farm)) return { reads, last, sighted: true };
    // Sharp, and not on the farm: the phone is not there.
    if (isSharp(fix)) break;
  }
  return { reads, last, sighted: false };
}

/**
 * After `fix` was judged: the burst it calls for, if any and if it fits in
 * its caps (counted before the first request, so a burst cut short still
 * counts); null when none ran.
 */
export async function burstAfter(
  fix: Fix,
  farms: readonly PresenceFarm[],
  store: BurstStore,
  deps: BurstDeps,
): Promise<BurstResult | null> {
  const farm = burstFarmOf(fix, farms, store.tracker());
  if (!farm || deps.stopped()) return null;
  const now = deps.now();
  const log = store.bursts();
  if (!burstAllowed(log, farm.id, now)) return null;
  store.saveBursts(withBurst(log, farm.id, now));
  return runBurst(deps, farm);
}
