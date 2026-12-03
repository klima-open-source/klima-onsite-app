/**
 * The farm-entry record in `onsite.db`, per person: the facts waiting to go
 * out, what the tracker remembers, the farm catalog and the person's answer to
 * «Antes de empezar». Like the outbox's store, the store itself belongs to the
 * phone; `forOwner(id)` is the only way in, and it only ever reads or touches
 * that person's rows — a phone is shared.
 *
 * Nothing here holds a person's position: the queue's columns are the fact
 * alone, the tracker's memory is phases and times, and the only coordinates
 * are the farms' own points, as the server gave them.
 *
 * Synchronous on purpose, as the outbox: the tracker's step runs inside the
 * transaction that reads and writes its state, so two runtimes (the app and a
 * background task) can never both read the same state and both write.
 */
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import { PresenceKind } from '~/features/presence/types';
import type { PresenceFarm } from '~/features/visits/presence';
import type { SqlDb, SqlRow } from '../outbox/sql';
import { EMPTY_BURST_LOG } from './burst';
import type { BurstLog } from './burst';
import type { FactEvidence, PresenceFact } from './evidence';
import { EMPTY_TRACKER, FarmPhase } from './tracker';
import type {
  FarmMemory,
  Moment,
  ReadingSignals,
  TrackerState,
} from './tracker';

const LOG_SCOPE = 'presence';

/** The person's answer to «Antes de empezar». */
export enum PresenceConsent {
  ACCEPTED = 'accepted',
  DECLINED = 'declined',
}

/** A fact waiting to go out, with the person it was recorded for. */
export interface QueuedPresenceEvent extends FactEvidence {
  id: string;
  /** The person signed in when it was recorded: it only ever goes out with their session. */
  ownerId: string;
  farmId: string;
  kind: PresenceKind;
  /** ISO 8601. */
  occurredAt: string;
}

/** Which catalog the phone has: the server's version (its ETag) and when it came. */
export interface CatalogMeta {
  etag: string | null;
  /** Epoch milliseconds. */
  fetchedAt: number;
}

/** What the tracker's step gives: the state to keep and the facts to queue. */
export type TrackStep = (state: TrackerState) => {
  state: TrackerState;
  facts: readonly PresenceFact[];
};

export interface PresenceOwnerStore {
  /**
   * Runs `step` over the kept state and keeps what it gives — the new state
   * and its facts, each with a fresh id from `newId` — in one transaction:
   * both or neither. Returns how many facts were queued.
   */
  track(step: TrackStep, newId: () => string): number;
  tracker(): TrackerState;
  /** Forgets what the tracker remembers, and when the bursts ran (a sign-out); the queue stays for when the person is back. */
  forgetTracker(): void;
  /** The caps' counts of the arrival bursts (`burst.ts`): a farm's times for the last hour, the day's count; none when nothing readable is kept. */
  bursts(): BurstLog;
  saveBursts(log: BurstLog): void;
  /** The oldest `limit` facts waiting. */
  pending(limit: number): QueuedPresenceEvent[];
  remove(ids: readonly string[]): void;
  farms(): PresenceFarm[];
  catalogMeta(): CatalogMeta | null;
  replaceCatalog(
    farms: readonly PresenceFarm[],
    etag: string | null,
    fetchedAt: number,
  ): void;
  /** The server said the catalog has not changed (304): only its time moves. */
  touchCatalog(fetchedAt: number): void;
  consent(): PresenceConsent | null;
  saveConsent(consent: PresenceConsent): void;
  /** When the record was paused because the server said the terms are not accepted; null when it is not. */
  pausedAt(): number | null;
  pause(at: number): void;
  /** Ends the pause: the next cold start tries the record again (once). */
  resume(): void;
}

export interface PresenceStore {
  forOwner(ownerId: string): PresenceOwnerStore;
  /** Drops anyone's facts that happened before `cutoff` (a person who never signs in again too), logging how many. */
  dropOlderThanForEveryone(cutoff: number): number;
  /** This phone's random id for the app, made once (with `newId`) and kept: the same for every person. */
  deviceId(newId: () => string): string;
}

enum PresenceKvKey {
  DEVICE_ID = 'device_id',
}

/** The person's keys in `onsite_kv`. */
enum PresenceKvPrefix {
  TRACKER = 'presence_tracker:',
  CATALOG = 'presence_catalog:',
  CONSENT = 'presence_consent:',
  PAUSED = 'presence_paused:',
  BURSTS = 'presence_bursts:',
}

const MESSAGE_TRACKER_UNREADABLE =
  'El estado del registro de ingreso no se pudo leer; empieza de nuevo.';

function droppedMessage(count: number): string {
  return `Se descartaron ${count} ingresos sin enviar por antiguos.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

const PHASES: ReadonlySet<string> = new Set(Object.values(FarmPhase));
const KINDS: ReadonlySet<string> = new Set(Object.values(PresenceKind));

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function flagOr(value: unknown): boolean | null | undefined {
  if (value === null || typeof value === 'boolean') return value;
  return undefined;
}

function numberOr(value: unknown): number | null | undefined {
  if (value === null || isTime(value)) return value;
  return undefined;
}

function asSignals(value: unknown): ReadingSignals | null {
  if (!isRecord(value)) return null;
  const mocked = flagOr(value.mocked);
  const elapsedMs = numberOr(value.elapsedMs);
  const bootCount = numberOr(value.bootCount);
  const autoTime = flagOr(value.autoTime);
  if (
    mocked === undefined ||
    elapsedMs === undefined ||
    bootCount === undefined ||
    autoTime === undefined
  ) {
    return null;
  }
  return { mocked, elapsedMs, bootCount, autoTime };
}

function asMoment(value: unknown): Moment | null {
  if (!isRecord(value) || !isTime(value.at)) return null;
  const signals = asSignals(value.signals);
  return signals ? { at: value.at, signals } : null;
}

function asMemory(value: unknown): FarmMemory | null {
  if (!isRecord(value)) return null;
  const { phase, mockedAny, watchEpoch } = value;
  if (typeof phase !== 'string' || !PHASES.has(phase)) return null;
  const since = asMoment(value.since);
  const lastSeen = asMoment(value.lastSeen);
  const exited = value.exited === null ? null : asMoment(value.exited);
  if (!since || !lastSeen || (value.exited !== null && !exited)) return null;
  if (typeof mockedAny !== 'boolean') return null;
  if (watchEpoch !== null && !(typeof watchEpoch === 'number' && Number.isInteger(watchEpoch))) {
    return null;
  }
  return {
    phase: phase as FarmPhase,
    since,
    lastSeen,
    mockedAny,
    watchEpoch,
    exited,
  };
}

/** The kept burst log, or none when it is not one (an older shape included: its counts are not worth keeping). */
function asBurstLog(value: unknown): BurstLog {
  if (!isRecord(value) || !isRecord(value.recent)) return EMPTY_BURST_LOG;
  const recent: Record<string, readonly number[]> = {};
  for (const [farmId, times] of Object.entries(value.recent)) {
    if (!Array.isArray(times) || !times.every(isTime)) return EMPTY_BURST_LOG;
    recent[farmId] = times;
  }
  const { day } = value;
  if (day === null) return { recent, day: null };
  if (!isRecord(day) || !isTime(day.since) || !isTime(day.count)) return EMPTY_BURST_LOG;
  return { recent, day: { since: day.since, count: day.count } };
}

/** The kept state, or null when it is not one. */
function asTracker(value: unknown): TrackerState | null {
  if (!isRecord(value) || !isRecord(value.farms)) return null;
  const { lastFixAt } = value;
  if (
    lastFixAt !== null &&
    (typeof lastFixAt !== 'number' || !Number.isFinite(lastFixAt))
  ) {
    return null;
  }
  const lastFixSignals =
    value.lastFixSignals === null ? null : asSignals(value.lastFixSignals);
  if (value.lastFixSignals !== null && !lastFixSignals) return null;
  const farms: Record<string, FarmMemory> = {};
  for (const [farmId, raw] of Object.entries(value.farms)) {
    const memory = asMemory(raw);
    if (!memory) return null;
    farms[farmId] = memory;
  }
  return { lastFixAt, lastFixSignals, farms };
}

function asMeta(value: unknown): CatalogMeta | null {
  if (!isRecord(value)) return null;
  const { etag, fetchedAt } = value;
  if (etag !== null && typeof etag !== 'string') return null;
  if (typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt)) return null;
  return { etag, fetchedAt };
}

function asConsent(value: unknown): PresenceConsent | null {
  return value === PresenceConsent.ACCEPTED || value === PresenceConsent.DECLINED
    ? value
    : null;
}

function farmOf(row: SqlRow): PresenceFarm {
  return {
    id: String(row.farm_id),
    code: String(row.code),
    site: { latitude: Number(row.latitude), longitude: Number(row.longitude) },
    radiusM: Number(row.radius_m),
  };
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function flagOrNull(value: unknown): boolean | null {
  return value === 1 ? true : value === 0 ? false : null;
}

function flagColumn(value: boolean | null): number | null {
  return value === null ? null : value ? 1 : 0;
}

/** An integer the column accepts, or null (the evidence is a claim: never a reason to lose the fact). */
function integerIn(value: number | null, min: number, max: number): number | null {
  return value !== null && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

const RADIUS_MIN_M = 100;
const RADIUS_MAX_M = 2000;

const EVENT_COLUMNS =
  'id, owner_id, farm_id, kind, occurred_at, radius_m, mocked, elapsed_ms, boot_count, auto_time, exit_observed';

function eventOf(row: SqlRow): QueuedPresenceEvent | null {
  const kind = String(row.kind);
  if (!KINDS.has(kind)) return null;
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    farmId: String(row.farm_id),
    kind: kind as PresenceKind,
    occurredAt: String(row.occurred_at),
    radiusM: numberOrNull(row.radius_m),
    mocked: flagOrNull(row.mocked),
    elapsedMs: numberOrNull(row.elapsed_ms),
    bootCount: numberOrNull(row.boot_count),
    autoTime: flagOrNull(row.auto_time),
    exitObserved: flagOrNull(row.exit_observed),
  };
}

function droppedOf(count: number): void {
  if (count > 0) {
    logger.error(LOG_SCOPE, new AppError('UNKNOWN', droppedMessage(count)));
  }
}

export function createPresenceStore(db: SqlDb): PresenceStore {
  function readKv(key: string): unknown {
    const [row] = db.execute('SELECT value FROM onsite_kv WHERE key = ?', [
      key,
    ]).rows;
    return row?.value;
  }

  function writeKv(key: string, value: string): void {
    db.execute(
      `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [key, value],
    );
  }

  function forOwner(ownerId: string): PresenceOwnerStore {
    const trackerKey = `${PresenceKvPrefix.TRACKER}${ownerId}`;
    const catalogKey = `${PresenceKvPrefix.CATALOG}${ownerId}`;
    const consentKey = `${PresenceKvPrefix.CONSENT}${ownerId}`;
    const pausedKey = `${PresenceKvPrefix.PAUSED}${ownerId}`;
    const burstsKey = `${PresenceKvPrefix.BURSTS}${ownerId}`;

    function tracker(): TrackerState {
      const raw = readKv(trackerKey);
      if (raw === undefined) return EMPTY_TRACKER;
      const state = asTracker(parseJson(raw));
      if (state) return state;
      logger.error(
        LOG_SCOPE,
        new AppError('UNKNOWN', MESSAGE_TRACKER_UNREADABLE),
      );
      return EMPTY_TRACKER;
    }

    function catalogMeta(): CatalogMeta | null {
      return asMeta(parseJson(readKv(catalogKey)));
    }

    function writeMeta(meta: CatalogMeta): void {
      writeKv(catalogKey, JSON.stringify(meta));
    }

    return {
      track(step, newId) {
        return db.transaction(() => {
          const result = step(tracker());
          writeKv(trackerKey, JSON.stringify(result.state));
          result.facts.forEach(fact =>
            db.execute(
              `INSERT INTO presence_events (${EVENT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                newId(),
                ownerId,
                fact.farmId,
                fact.kind,
                new Date(fact.occurredAt).toISOString(),
                integerIn(fact.radiusM, RADIUS_MIN_M, RADIUS_MAX_M),
                flagColumn(fact.mocked),
                integerIn(fact.elapsedMs, 0, Number.MAX_SAFE_INTEGER),
                integerIn(fact.bootCount, 0, Number.MAX_SAFE_INTEGER),
                flagColumn(fact.autoTime),
                // Departures only, settled now and never rewritten.
                fact.kind === PresenceKind.DEPARTURE
                  ? flagColumn(fact.exitObserved === true)
                  : null,
              ],
            ),
          );
          return result.facts.length;
        });
      },

      tracker,

      forgetTracker() {
        db.transaction(() => {
          db.execute('DELETE FROM onsite_kv WHERE key = ?', [trackerKey]);
          db.execute('DELETE FROM onsite_kv WHERE key = ?', [burstsKey]);
        });
      },

      bursts: () => asBurstLog(parseJson(readKv(burstsKey))),

      saveBursts(log) {
        writeKv(burstsKey, JSON.stringify(log));
      },

      pending(limit) {
        return db
          .execute(
            `SELECT ${EVENT_COLUMNS} FROM presence_events WHERE owner_id = ? ORDER BY occurred_at, id LIMIT ?`,
            [ownerId, limit],
          )
          .rows.flatMap(row => {
            const event = eventOf(row);
            return event ? [event] : [];
          });
      },

      remove(ids) {
        if (ids.length === 0) return;
        db.transaction(() =>
          ids.forEach(id =>
            db.execute(
              'DELETE FROM presence_events WHERE id = ? AND owner_id = ?',
              [id, ownerId],
            ),
          ),
        );
      },

      farms() {
        return db
          .execute(
            'SELECT farm_id, code, latitude, longitude, radius_m FROM presence_farms WHERE owner_id = ? ORDER BY code, farm_id',
            [ownerId],
          )
          .rows.map(farmOf);
      },

      catalogMeta,

      replaceCatalog(farms, etag, fetchedAt) {
        db.transaction(() => {
          db.execute('DELETE FROM presence_farms WHERE owner_id = ?', [
            ownerId,
          ]);
          farms.forEach(farm => {
            if (!farm.site) return;
            db.execute(
              'INSERT INTO presence_farms (owner_id, farm_id, code, latitude, longitude, radius_m) VALUES (?, ?, ?, ?, ?, ?)',
              [
                ownerId,
                farm.id,
                farm.code,
                farm.site.latitude,
                farm.site.longitude,
                farm.radiusM,
              ],
            );
          });
          writeMeta({ etag, fetchedAt });
        });
      },

      touchCatalog(fetchedAt) {
        db.transaction(() => {
          const meta = catalogMeta();
          writeMeta({ etag: meta?.etag ?? null, fetchedAt });
        });
      },

      consent: () => asConsent(readKv(consentKey)),

      saveConsent(consent) {
        writeKv(consentKey, consent);
      },

      pausedAt() {
        const raw = readKv(pausedKey);
        if (raw === undefined) return null;
        const at = Number(raw);
        return Number.isFinite(at) ? at : null;
      },

      pause(at) {
        writeKv(pausedKey, String(at));
      },

      resume() {
        db.execute('DELETE FROM onsite_kv WHERE key = ?', [pausedKey]);
      },
    };
  }

  return {
    forOwner,

    dropOlderThanForEveryone(cutoff) {
      const iso = new Date(cutoff).toISOString();
      const count = db.transaction(() => {
        const old = Number(
          db.execute(
            'SELECT COUNT(*) AS n FROM presence_events WHERE occurred_at < ?',
            [iso],
          ).rows[0]?.n ?? 0,
        );
        if (old > 0) {
          db.execute('DELETE FROM presence_events WHERE occurred_at < ?', [iso]);
        }
        return old;
      });
      droppedOf(count);
      return count;
    },

    deviceId(newId) {
      return db.transaction(() => {
        const kept = readKv(PresenceKvKey.DEVICE_ID);
        if (typeof kept === 'string' && kept !== '') return kept;
        const made = newId();
        writeKv(PresenceKvKey.DEVICE_ID, made);
        return made;
      });
    },
  };
}
