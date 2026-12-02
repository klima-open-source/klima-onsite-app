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
import { EMPTY_TRACKER, FarmPhase } from './tracker';
import type {
  FarmMemory,
  PresenceEvent,
  TrackerState,
} from './tracker';

const LOG_SCOPE = 'presence';

/** The person's answer to «Antes de empezar». */
export enum PresenceConsent {
  ACCEPTED = 'accepted',
  DECLINED = 'declined',
}

/** A fact waiting to go out. */
export interface QueuedPresenceEvent {
  id: string;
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
  events: readonly PresenceEvent[];
};

export interface PresenceOwnerStore {
  /**
   * Runs `step` over the kept state and keeps what it gives — the new state
   * and its events, each with a fresh id from `newId` — in one transaction:
   * both or neither. Returns how many events were queued.
   */
  track(step: TrackStep, newId: () => string): number;
  tracker(): TrackerState;
  /** Forgets what the tracker remembers (a sign-out); the queue stays for when the person is back. */
  forgetTracker(): void;
  /** The oldest `limit` facts waiting. */
  pending(limit: number): QueuedPresenceEvent[];
  remove(ids: readonly string[]): void;
  /** Drops the facts that happened before `cutoff` (epoch ms), logging how many. Returns that count. */
  dropOlderThan(cutoff: number): number;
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
}

export interface PresenceStore {
  forOwner(ownerId: string): PresenceOwnerStore;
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

function asMemory(value: unknown): FarmMemory | null {
  if (!isRecord(value)) return null;
  const { phase, since } = value;
  if (typeof phase !== 'string' || !PHASES.has(phase)) return null;
  if (typeof since !== 'number' || !Number.isFinite(since)) return null;
  return { phase: phase as FarmPhase, since };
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
  const farms: Record<string, FarmMemory> = {};
  for (const [farmId, raw] of Object.entries(value.farms)) {
    const memory = asMemory(raw);
    if (!memory) return null;
    farms[farmId] = memory;
  }
  return { lastFixAt, farms };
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

function eventOf(row: SqlRow): QueuedPresenceEvent | null {
  const kind = String(row.kind);
  if (!KINDS.has(kind)) return null;
  return {
    id: String(row.id),
    farmId: String(row.farm_id),
    kind: kind as PresenceKind,
    occurredAt: String(row.occurred_at),
  };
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
          result.events.forEach(event =>
            db.execute(
              'INSERT INTO presence_events (id, owner_id, farm_id, kind, occurred_at) VALUES (?, ?, ?, ?, ?)',
              [
                newId(),
                ownerId,
                event.farmId,
                event.kind,
                new Date(event.occurredAt).toISOString(),
              ],
            ),
          );
          return result.events.length;
        });
      },

      tracker,

      forgetTracker() {
        db.execute('DELETE FROM onsite_kv WHERE key = ?', [trackerKey]);
      },

      pending(limit) {
        return db
          .execute(
            'SELECT id, farm_id, kind, occurred_at FROM presence_events WHERE owner_id = ? ORDER BY occurred_at, id LIMIT ?',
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

      dropOlderThan(cutoff) {
        const iso = new Date(cutoff).toISOString();
        const count = db.transaction(() => {
          const old = Number(
            db.execute(
              'SELECT COUNT(*) AS n FROM presence_events WHERE owner_id = ? AND occurred_at < ?',
              [ownerId, iso],
            ).rows[0]?.n ?? 0,
          );
          if (old > 0) {
            db.execute(
              'DELETE FROM presence_events WHERE owner_id = ? AND occurred_at < ?',
              [ownerId, iso],
            );
          }
          return old;
        });
        if (count > 0) {
          logger.error(LOG_SCOPE, new AppError('UNKNOWN', droppedMessage(count)));
        }
        return count;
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
    };
  }

  return {
    forOwner,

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
