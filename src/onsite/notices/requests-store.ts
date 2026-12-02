/**
 * The last copy of «Lo que pediste» and what the person has seen of it, in
 * `onsite_kv`, per person: so «Avisos» shows something without signal, and
 * the card counts what changed since she last looked. A phone is shared:
 * `forOwner(id)` only ever reads or writes that person's keys, and when
 * another person signs in, or she signs out, the others' go
 * (`forgetAllBut`). Nothing else of the phone is touched.
 */
import { z } from 'zod';
import { BlockerStatus, VarianceReason } from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import type { SqlDb } from '../outbox/sql';
import type { SeenRequests } from './requests';

/** The requests as the server last gave them, and when (ISO 8601). */
export interface RequestsCopy {
  items: MyBlocker[];
  fetchedAt: string;
}

export interface RequestsOwnerStore {
  /** Null when there is none, or it cannot be read. */
  copy(): RequestsCopy | null;
  saveCopy(copy: RequestsCopy): void;
  /** Null until she first opens «Avisos». */
  seen(): SeenRequests | null;
  saveSeen(seen: SeenRequests): void;
}

export interface RequestsStore {
  forOwner(userId: string): RequestsOwnerStore;
  /** Everyone's copy and marks but `keep`'s; with `keep` null, everyone's. */
  forgetAllBut(keep: string | null): void;
}

/** The person's keys in `onsite_kv`. */
enum RequestsKvPrefix {
  COPY = 'requests_copy:',
  SEEN = 'requests_seen:',
}

const ItemSchema = z.object({
  id: z.string(),
  description: z.string(),
  category: z.enum(VarianceReason),
  status: z.enum(BlockerStatus),
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  closedByName: z.string().nullable(),
});

const CopySchema = z.object({
  items: z.array(ItemSchema),
  fetchedAt: z.string(),
});

const SeenSchema = z.record(z.string(), z.enum(BlockerStatus));

function parsed<T>(schema: z.ZodType<T>, value: unknown): T | null {
  if (typeof value !== 'string') return null;
  try {
    const read = schema.safeParse(JSON.parse(value));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

export function createRequestsStore(db: SqlDb): RequestsStore {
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

  return {
    forOwner(userId) {
      const copyKey = `${RequestsKvPrefix.COPY}${userId}`;
      const seenKey = `${RequestsKvPrefix.SEEN}${userId}`;
      return {
        copy: () => parsed(CopySchema, readKv(copyKey)),
        saveCopy: copy => writeKv(copyKey, JSON.stringify(copy)),
        seen: () => parsed(SeenSchema, readKv(seenKey)),
        saveSeen: seen => writeKv(seenKey, JSON.stringify(seen)),
      };
    },

    forgetAllBut(keep) {
      const prefixes = Object.values(RequestsKvPrefix);
      const ofRequests = prefixes
        .map(() => 'substr(key, 1, ?) = ?')
        .join(' OR ');
      const params = prefixes.flatMap(prefix => [prefix.length, prefix]);
      if (keep === null) {
        db.execute(`DELETE FROM onsite_kv WHERE ${ofRequests}`, params);
        return;
      }
      db.execute(
        `DELETE FROM onsite_kv WHERE (${ofRequests}) AND key NOT IN (${prefixes
          .map(() => '?')
          .join(', ')})`,
        [...params, ...prefixes.map(prefix => `${prefix}${keep}`)],
      );
    },
  };
}
