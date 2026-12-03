/**
 * The dictations of stock movements waiting to go out, in `onsite.db`, per person: the outbox's rule for a shared phone,
 * and the frames' queue's shape. `forOwner(id)` is the only way in, and it only ever reads or touches that person's rows,
 * so a recording is never sent under another person's session. The audio is a file in the outbox's folder; here is its
 * place — never what was said: nothing is transcribed on the phone.
 *
 * Synchronous on purpose, as the outbox's store: nothing else in the runtime runs between a read and a write.
 */
import { AppError } from '~/core/errors';
import type { SqlDb, SqlRow } from '../outbox/sql';
import { DictationRefusal } from './dictation-verdict';

/** A recording waiting to go out, with the person it was made for. */
export interface QueuedDictation {
  /** The recording's id and its file's name: the server takes the same one twice as the same dictation. */
  id: string;
  /** The person signed in when it was recorded: it only ever goes out with their session. */
  ownerId: string;
  /** ISO 8601: when the recording ended. */
  spokenAt: string;
  /** The audio, relative to the documents folder. */
  relPath: string;
  mime: string;
  size: number;
  /** Why the server refused it for good; null while it is still to be sent. The audio stays until the person lets it go. */
  refusal: DictationRefusal | null;
}

export interface DictationsOwnerQueue {
  /** Keeps a recording still to be sent; `refusal` is the queue's to set (`markRefused`), never the caller's. */
  enqueue(dictation: Omit<QueuedDictation, 'refusal'>): void;
  /** The oldest `limit` recordings this person has waiting to be sent: a refused one is not among them. */
  pending(limit: number): QueuedDictation[];
  /** How many this person has waiting to be sent. */
  pendingCount(): number;
  /** The recordings the server refused for good, oldest first: they wait for the person, with their reason. */
  refused(): QueuedDictation[];
  /** Marks a recording refused for good; it is no longer sent, and its file stays. */
  markRefused(id: string, reason: DictationRefusal): void;
  remove(id: string): void;
}

export interface DictationQueue {
  forOwner(ownerId: string): DictationsOwnerQueue;
  /**
   * What a phone's account kept under its own id, before the server said which person it holds, is the person's: moved
   * once, as the outbox's reports and the frames are. Returns how many recordings moved.
   */
  adoptOwner(fromOwner: string, toOwner: string): number;
}

const COLUMNS = 'id, owner_id, spoken_at, rel_path, mime, size_bytes, refused_reason';
const REFUSALS: ReadonlySet<string> = new Set(Object.values(DictationRefusal));

function dictationOf(row: SqlRow): QueuedDictation {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    spokenAt: String(row.spoken_at),
    relPath: String(row.rel_path),
    mime: String(row.mime),
    size: Number(row.size_bytes),
    refusal: REFUSALS.has(String(row.refused_reason))
      ? (String(row.refused_reason) as DictationRefusal)
      : null,
  };
}

export function createDictationQueue(db: SqlDb): DictationQueue {
  return {
    adoptOwner(fromOwner, toOwner) {
      if (fromOwner === toOwner) return 0;
      const moved = Number(
        db.execute(
          'SELECT COUNT(*) AS n FROM dictation_queue WHERE owner_id = ?',
          [fromOwner],
        ).rows[0]?.n ?? 0,
      );
      if (moved > 0) {
        db.execute(
          'UPDATE dictation_queue SET owner_id = ? WHERE owner_id = ?',
          [toOwner, fromOwner],
        );
      }
      return moved;
    },

    forOwner(ownerId) {
      return {
        enqueue(dictation) {
          if (dictation.ownerId !== ownerId) {
            throw new AppError(
              'UNKNOWN',
              'Esta grabación es de otra persona: no se guarda aquí.',
            );
          }
          db.execute(
            `INSERT OR IGNORE INTO dictation_queue (id, owner_id, spoken_at, rel_path, mime, size_bytes) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              dictation.id,
              ownerId,
              dictation.spokenAt,
              dictation.relPath,
              dictation.mime,
              dictation.size,
            ],
          );
        },

        pending(limit) {
          return db
            .execute(
              `SELECT ${COLUMNS} FROM dictation_queue WHERE owner_id = ? AND refused_reason IS NULL ORDER BY spoken_at, id LIMIT ?`,
              [ownerId, limit],
            )
            .rows.map(dictationOf);
        },

        pendingCount() {
          return Number(
            db.execute(
              'SELECT COUNT(*) AS n FROM dictation_queue WHERE owner_id = ? AND refused_reason IS NULL',
              [ownerId],
            ).rows[0]?.n ?? 0,
          );
        },

        refused() {
          return db
            .execute(
              `SELECT ${COLUMNS} FROM dictation_queue WHERE owner_id = ? AND refused_reason IS NOT NULL ORDER BY spoken_at, id`,
              [ownerId],
            )
            .rows.map(dictationOf);
        },

        markRefused(id, reason) {
          db.execute(
            'UPDATE dictation_queue SET refused_reason = ? WHERE id = ? AND owner_id = ?',
            [reason, id, ownerId],
          );
        },

        remove(id) {
          db.execute(
            'DELETE FROM dictation_queue WHERE id = ? AND owner_id = ?',
            [id, ownerId],
          );
        },
      };
    },
  };
}
