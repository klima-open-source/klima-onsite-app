/**
 * One sender per phone, across runtimes. Inside a runtime the run is already
 * one at a time (`createCoalescingRunner`); this lease, kept in `onsite_kv`,
 * is for the day a second runtime exists — a background task in its own
 * process — so two never send the same queue at once (spec §5.3). If one ever
 * slipped through, the server still keeps a single copy (ids from the phone,
 * Discord nonce).
 *
 * A lease has a holder (one id per runtime) and an expiry. The holder renews
 * it by acquiring again; a runtime that dies holding it blocks the others only
 * until it expires. Read and written in one transaction (`BEGIN IMMEDIATE`),
 * so two runtimes cannot both see it free.
 */
import { logger } from '~/core/logger';
import type { SqlDb } from './sql';

/** How long a run holds the lease between renewals: a run killed mid-send blocks the next one this long, at most. */
export const OUTBOX_LEASE_TTL_MS = 120_000;

/**
 * Whether the run asking to write still holds the lease. The store reads it
 * inside the write's own transaction (the lease and the store share one
 * connection), so a run that lost the lease writes nothing.
 */
export interface WriteFence {
  holds(): boolean;
}

export interface OutboxLease {
  /**
   * Takes the lease, or renews it for its holder. False while another
   * holder's is in force, and False when the database stays locked past its
   * wait (another runtime is writing): skip this run, try the next.
   */
  acquire(holder: string, ttlMs?: number): boolean;
  /** Moves the expiry of a lease the holder still has in force. False once it lapsed or is someone else's: that run must stop. */
  renew(holder: string, ttlMs?: number): boolean;
  /** Gives it back, only if `holder` still has it. */
  release(holder: string): void;
  /** Whether `holder`'s lease is in force right now. */
  holds(holder: string): boolean;
  /** The fence for `holder`'s writes: `store.forOwner(id).fencedBy(lease.fence(holder))`. */
  fence(holder: string): WriteFence;
}

enum OnsiteKvKey {
  OUTBOX_LEASE = 'outbox_lease',
}

interface LeaseValue {
  holder: string;
  expiresAt: number;
  /** How long its holder asked for: a lease further ahead than this came from a clock that went back. */
  ttlMs: number;
}

function parseLease(value: unknown): LeaseValue | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'holder' in parsed &&
      'expiresAt' in parsed &&
      'ttlMs' in parsed &&
      typeof parsed.holder === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      typeof parsed.ttlMs === 'number'
    ) {
      return {
        holder: parsed.holder,
        expiresAt: parsed.expiresAt,
        ttlMs: parsed.ttlMs,
      };
    }
  } catch {
    // Unreadable: no lease anyone can hold.
  }
  return null;
}

/** The error SQLite raises when another connection holds the write lock past the busy wait. */
function isBusy(err: unknown): boolean {
  // Read by shape, not `instanceof`: a native error may come from another realm.
  const message =
    typeof err === 'object' && err !== null && 'message' in err
      ? String(err.message)
      : '';
  return /SQLITE_BUSY|SQLITE_LOCKED|database (table )?is locked/i.test(message);
}

export function createSqliteLease(
  db: SqlDb,
  now: () => number = Date.now,
): OutboxLease {
  function current(): LeaseValue | null {
    const [row] = db.execute('SELECT value FROM onsite_kv WHERE key = ?', [
      OnsiteKvKey.OUTBOX_LEASE,
    ]).rows;
    return row ? parseLease(row.value) : null;
  }

  /** In force: not expired, and not further ahead than its holder asked for — a clock that went back must not keep everyone out for hours. */
  function inForce(lease: LeaseValue | null, at: number): lease is LeaseValue {
    return (
      lease !== null &&
      at < lease.expiresAt &&
      lease.expiresAt - at <= lease.ttlMs
    );
  }

  /**
   * One `BEGIN IMMEDIATE`: `mayTake` sees the lease as it is at that instant
   * and decides; if it says yes the lease is written for `holder`.
   */
  function take(
    holder: string,
    ttlMs: number,
    mayTake: (lease: LeaseValue | null, at: number) => boolean,
  ): boolean {
    if (!(ttlMs > 0)) throw new RangeError('A lease needs a positive time.');
    try {
      return db.transaction(() => {
        const at = now();
        if (!mayTake(current(), at)) return false;
        const next: LeaseValue = { holder, expiresAt: at + ttlMs, ttlMs };
        db.execute(
          `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
          [OnsiteKvKey.OUTBOX_LEASE, JSON.stringify(next)],
        );
        return true;
      });
    } catch (err) {
      // Someone else is writing: not this run's turn.
      if (isBusy(err)) return false;
      throw err;
    }
  }

  /** A new run: takes it unless someone else's is in force. */
  const acquire = (holder: string, ttlMs: number): boolean =>
    take(
      holder,
      ttlMs,
      (lease, at) => !(inForce(lease, at) && lease.holder !== holder),
    );

  /**
   * A running run: extends its own lease only while it is still in force. One
   * that lapsed is over, even if nobody holds the lease now — while it was
   * frozen another run may have read, sent and released, so what this one
   * holds in memory is stale. A new run acquires again and reads again.
   */
  const renew = (holder: string, ttlMs: number): boolean =>
    take(
      holder,
      ttlMs,
      (lease, at) => inForce(lease, at) && lease.holder === holder,
    );

  function holds(holder: string): boolean {
    const lease = current();
    return inForce(lease, now()) && lease.holder === holder;
  }

  return {
    acquire: (holder, ttlMs = OUTBOX_LEASE_TTL_MS) => acquire(holder, ttlMs),
    renew: (holder, ttlMs = OUTBOX_LEASE_TTL_MS) => renew(holder, ttlMs),
    holds,
    fence: holder => ({ holds: () => holds(holder) }),

    release(holder) {
      try {
        db.transaction(() => {
          if (current()?.holder !== holder) return;
          db.execute('DELETE FROM onsite_kv WHERE key = ?', [
            OnsiteKvKey.OUTBOX_LEASE,
          ]);
        });
      } catch (err) {
        // It expires on its own; a failed release only delays the next run.
        logger.error('outbox', err);
      }
    },
  };
}
