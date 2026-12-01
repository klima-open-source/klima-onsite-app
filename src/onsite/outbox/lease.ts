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

export interface OutboxLease {
  /** Takes the lease, or renews it for its holder. False while another holder's is in force. */
  acquire(holder: string, ttlMs: number): boolean;
  /** Gives it back, only if `holder` still has it. */
  release(holder: string): void;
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

  return {
    acquire(holder, ttlMs) {
      if (!(ttlMs > 0)) throw new RangeError('A lease needs a positive time.');
      return db.transaction(() => {
        const at = now();
        const lease = current();
        // In force: not expired, and not further ahead than its holder asked
        // for — a clock that went back must not keep everyone out for hours.
        const inForce =
          lease !== null &&
          at < lease.expiresAt &&
          lease.expiresAt - at <= lease.ttlMs;
        if (inForce && lease.holder !== holder) return false;
        const next: LeaseValue = { holder, expiresAt: at + ttlMs, ttlMs };
        db.execute(
          `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
          [OnsiteKvKey.OUTBOX_LEASE, JSON.stringify(next)],
        );
        return true;
      });
    },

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
