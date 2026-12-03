/**
 * The last schedule of the obra the server gave, with when, in `onsite_kv`, per person: so «Cómo va la obra» shows
 * it without signal. A phone is shared: `forOwner(id)` only ever reads or writes that person's key (the owner key,
 * `ownerKeyOf`), and when another person's is loaded, or she signs out, the others' go (`forgetAllBut`). A copy that
 * cannot be read is none — never a number.
 */
import { z } from 'zod';
import type { ProjectSchedule } from '~/features/schedule/types';
import type { SqlDb } from '../outbox/sql';
import { ProjectScheduleSchema } from './schedule-gateway';

/** The schedule as the server last gave it, and when this phone got it (ISO 8601). */
export interface ScheduleCopy {
  schedule: ProjectSchedule;
  fetchedAt: string;
}

export interface ScheduleOwnerStore {
  /** Null when there is none, or it cannot be read. */
  copy(): ScheduleCopy | null;
  saveCopy(copy: ScheduleCopy): void;
}

export interface ScheduleStore {
  forOwner(userId: string): ScheduleOwnerStore;
  /** Everyone's copy but `keep`'s; with `keep` null, everyone's. */
  forgetAllBut(keep: string | null): void;
}

/** The person's key in `onsite_kv`. */
const COPY_PREFIX = 'schedule_copy:';

const CopySchema = z.object({
  schedule: ProjectScheduleSchema,
  fetchedAt: z.string(),
});

function parsedCopy(value: unknown): ScheduleCopy | null {
  if (typeof value !== 'string') return null;
  try {
    const read = CopySchema.safeParse(JSON.parse(value));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

export function createScheduleStore(db: SqlDb): ScheduleStore {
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
