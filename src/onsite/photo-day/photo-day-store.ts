/**
 * The last answer of «Foto del día» the server gave a person, in `onsite_kv`, per person: so the card shows its
 * points without signal. A phone is shared: `forOwner(id)` only ever reads or writes that person's key, and when
 * someone else's is loaded or she signs out, the others' go (`forgetAllBut`). A copy that cannot be read is none.
 */
import type { TodayPhotoPoints } from '~/features/fotograma/types';
import type { SqlDb } from '../outbox/sql';
import { TodaySchema } from './photo-gateway';

export interface PhotoDayOwnerStore {
  /** Null when there is none, or it cannot be read. */
  copy(): TodayPhotoPoints | null;
  saveCopy(answer: TodayPhotoPoints): void;
}

export interface PhotoDayStore {
  forOwner(userId: string): PhotoDayOwnerStore;
  /** Everyone's copy but `keep`'s; with `keep` null, everyone's. */
  forgetAllBut(keep: string | null): void;
}

const COPY_PREFIX = 'photo_day_copy:';

function parsed(value: unknown): TodayPhotoPoints | null {
  if (typeof value !== 'string') return null;
  try {
    const read = TodaySchema.safeParse(JSON.parse(value));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

export function createPhotoDayStore(db: SqlDb): PhotoDayStore {
  return {
    forOwner(userId) {
      const key = `${COPY_PREFIX}${userId}`;
      return {
        copy: () => {
          const [row] = db.execute('SELECT value FROM onsite_kv WHERE key = ?', [
            key,
          ]).rows;
          return parsed(row?.value);
        },
        saveCopy: answer =>
          db.execute(
            `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
            [key, JSON.stringify(answer)],
          ),
      };
    },

    forgetAllBut(keep) {
      db.execute(
        'DELETE FROM onsite_kv WHERE substr(key, 1, ?) = ? AND key <> ?',
        [COPY_PREFIX.length, COPY_PREFIX, keep === null ? '' : `${COPY_PREFIX}${keep}`],
      );
    },
  };
}
