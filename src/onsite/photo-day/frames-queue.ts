/**
 * The frames of «Foto del día» waiting to go out, in `onsite.db`, per person: the outbox's rule for a shared phone.
 * `forOwner(id)` is the only way in, and it only ever reads or touches that person's rows, so a frame is never
 * sent under another person's session. The photo itself is a file in the outbox's folder; here is its place.
 *
 * Nothing here holds a position: a frame is who, which point, how it was framed and when.
 *
 * Synchronous on purpose, as the outbox's store: nothing else in the runtime runs between a read and a write.
 */
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import { PhotoFraming } from '~/features/fotograma/types';
import type { SqlDb, SqlRow } from '../outbox/sql';

const LOG_SCOPE = 'photo-day';

/** A frame waiting to go out, with the person it was taken for. */
export interface QueuedFrame {
  /** The frame's id and its file's name: the server takes the same one twice as the same frame. */
  id: string;
  /** The person signed in when it was taken: it only ever goes out with their session. */
  ownerId: string;
  projectId: string;
  pointId: string;
  framing: PhotoFraming;
  /** ISO 8601: when the camera took it. */
  capturedAt: string;
  /** The Bogotá day of `capturedAt`. */
  capturedOn: string;
  /** The photo, relative to the documents folder. */
  relPath: string;
  mime: string;
  size: number;
}

export interface FramesOwnerQueue {
  enqueue(frame: QueuedFrame): void;
  /** The oldest `limit` frames this person has waiting. */
  pending(limit: number): QueuedFrame[];
  remove(id: string): void;
  /** The points this person has a frame waiting for, taken on this Bogotá day. */
  pointsQueuedOn(day: string): string[];
}

export interface FramesQueue {
  forOwner(ownerId: string): FramesOwnerQueue;
}

const COLUMNS =
  'id, owner_id, project_id, point_id, framing, captured_at, captured_on, rel_path, mime, size_bytes';
const FRAMINGS: ReadonlySet<string> = new Set(Object.values(PhotoFraming));

function frameOf(row: SqlRow): QueuedFrame | null {
  const framing = String(row.framing);
  if (!FRAMINGS.has(framing)) return null;
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    projectId: String(row.project_id),
    pointId: String(row.point_id),
    framing: framing as PhotoFraming,
    capturedAt: String(row.captured_at),
    capturedOn: String(row.captured_on),
    relPath: String(row.rel_path),
    mime: String(row.mime),
    size: Number(row.size_bytes),
  };
}

export function createFramesQueue(db: SqlDb): FramesQueue {
  return {
    forOwner(ownerId) {
      return {
        enqueue(frame) {
          if (frame.ownerId !== ownerId) {
            throw new AppError(
              'UNKNOWN',
              'Esta foto es de otra persona: no se guarda aquí.',
            );
          }
          db.execute(
            `INSERT OR IGNORE INTO photo_frame_queue (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              frame.id,
              ownerId,
              frame.projectId,
              frame.pointId,
              frame.framing,
              frame.capturedAt,
              frame.capturedOn,
              frame.relPath,
              frame.mime,
              frame.size,
            ],
          );
        },

        pending(limit) {
          return db
            .execute(
              `SELECT ${COLUMNS} FROM photo_frame_queue WHERE owner_id = ? ORDER BY captured_at, id LIMIT ?`,
              [ownerId, limit],
            )
            .rows.flatMap(row => {
              const frame = frameOf(row);
              if (!frame) {
                // Set aside, never handed out and never deleted: its file may be the only copy.
                logger.error(
                  LOG_SCOPE,
                  new AppError('UNKNOWN', 'Una foto guardada no se pudo leer.'),
                );
              }
              return frame ? [frame] : [];
            });
        },

        remove(id) {
          db.execute(
            'DELETE FROM photo_frame_queue WHERE id = ? AND owner_id = ?',
            [id, ownerId],
          );
        },

        pointsQueuedOn(day) {
          return db
            .execute(
              'SELECT DISTINCT point_id FROM photo_frame_queue WHERE owner_id = ? AND captured_on = ?',
              [ownerId, day],
            )
            .rows.map(row => String(row.point_id));
        },
      };
    },
  };
}
