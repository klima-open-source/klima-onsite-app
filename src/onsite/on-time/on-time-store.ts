/**
 * The last count of «Reportes a tiempo» the server gave, with when, in
 * `onsite_kv`, per person: so «Mi registro» shows it without signal. A phone
 * is shared: `forOwner(id)` only ever reads or writes that person's key, and
 * when another person's is loaded, or she signs out, the others' go
 * (`forgetAllBut`). A copy that cannot be read is none — never a number.
 * Nothing else of the phone is touched.
 */
import { z } from 'zod';
import type { MonthOnTime } from '~/features/ranking/types';
import type { SqlDb } from '../outbox/sql';
import { MonthOnTimeSchema } from './on-time-gateway';

/** The count as the server last gave it, and when (ISO 8601). */
export interface OnTimeCopy {
  count: MonthOnTime;
  fetchedAt: string;
}

export interface OnTimeOwnerStore {
  /** Null when there is none, or it cannot be read. */
  copy(): OnTimeCopy | null;
  saveCopy(copy: OnTimeCopy): void;
}

export interface OnTimeStore {
  forOwner(userId: string): OnTimeOwnerStore;
  /** Everyone's copy but `keep`'s; with `keep` null, everyone's. */
  forgetAllBut(keep: string | null): void;
}

/** The person's key in `onsite_kv`. */
const COPY_PREFIX = 'on_time_copy:';

const CopySchema = z.object({
  count: MonthOnTimeSchema,
  fetchedAt: z.string(),
});

function parsedCopy(value: unknown): OnTimeCopy | null {
  if (typeof value !== 'string') return null;
  try {
    const read = CopySchema.safeParse(JSON.parse(value));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

export function createOnTimeStore(db: SqlDb): OnTimeStore {
  return {
    forOwner(userId) {
      const key = `${COPY_PREFIX}${userId}`;
      return {
        copy: () => {
          const [row] = db.execute(
            'SELECT value FROM onsite_kv WHERE key = ?',
            [key],
          ).rows;
          return parsedCopy(row?.value);
        },
        saveCopy: copy =>
          db.execute(
            `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
            [key, JSON.stringify(copy)],
          ),
      };
    },

    forgetAllBut(keep) {
      db.execute(
        'DELETE FROM onsite_kv WHERE substr(key, 1, ?) = ? AND key <> ?',
        [
          COPY_PREFIX.length,
          COPY_PREFIX,
          keep === null ? '' : `${COPY_PREFIX}${keep}`,
        ],
      );
    },
  };
}
