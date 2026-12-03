/**
 * The outbox on the phone: `onsite.db` behind the shared logic's port
 * (`OutboxStore`), so `syncOutbox` and `pruneOutbox` run here unchanged, as
 * they do over IndexedDB in the browser (spec §5.3).
 *
 * The store itself is not that port: it belongs to the phone, and a phone is
 * shared. `forOwner(ownerId)` is the port — a view that only ever reads or
 * touches that person's reports — and `fencedBy(fence)` narrows it further for
 * a background run, whose every write first checks, in the same transaction,
 * that it still holds the lease. What the unbound store answers is counts,
 * never someone's content.
 *
 * The entry is kept whole as JSON; its owner, stage and dates are copied to
 * columns to query by. Files live on disk (`OnsiteFiles`) and the database
 * keeps their path relative to the documents folder.
 *
 * What this store adds to the port, because a report has no other copy:
 * - every read-modify-write is one SQLite transaction, so a capture the
 *   resident adds during a run is never written over;
 * - a recording is never deleted because something around it failed: a file
 *   is only replaced by a newer copy of the same capture;
 * - an entry is never written pointing at a file that is not stored;
 * - an entry never changes owner, is never written over, and an entry not yet
 *   sent is never removed;
 * - a row it cannot read is set aside — never handed out, never deleted — so
 *   one damaged row cannot stop the rest of the queue.
 *
 * Anything it throws is a plain or `UNKNOWN` error: to the shared logic that
 * means "retry later", never "refused".
 */
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import { mediaExtension } from '~/features/reports/media';
import type {
  OutboxEntry,
  OutboxMedia,
  OutboxStore,
  StoredFile,
} from '~/features/reports/outbox';
import { isWaiting, SyncStage } from '~/features/reports/outbox';
import { MediaKind } from '~/features/reports/types';
import type { CaptureExtension } from './files';
import type { WriteFence } from './lease';
import { isThenable } from './sql';
import type { SqlDb, SqlRow, SqlValue } from './sql';

/** A stored photo or voice note, as the native gateway sends it: `{ uri, type: mime, name }`. */
export interface NativeFile extends StoredFile {
  readonly uri: string;
  readonly mime: string;
}

/** The outbox's folder on disk. Paths are relative to the app's documents folder. */
export interface OnsiteFiles {
  /**
   * Moves a capture out of its temporary file into the outbox's folder. If the
   * temporary file is already gone and the stored one is there, that is a save
   * cut short after the move: the stored file is kept and described.
   */
  saveFrom(
    tmpPath: string,
    mediaId: string,
    extension: string,
  ): Promise<{ relPath: string; size: number }>;
  /** Creates `Documents/onsite/tmp` (out of the cloud backup) and returns it: where captures are written. */
  prepareTmpDir(): Promise<string>;
  /** Where the capture of `mediaId` goes: under `onsite/tmp`, never a purgeable folder; with `extension` only when a recorder needs one. */
  tmpPathFor(mediaId: string, extension?: CaptureExtension): string;
  /** Whether `path` is exactly one file directly inside the capture folder, written the plain way (`tmpPathFor`). The only kind of path `saveFile` accepts. */
  isCaptureTmp(path: string): boolean;
  /** Whether a regular capture file (not a folder) is there. */
  hasTemp(path: string): Promise<boolean>;
  /** The stored file's size in bytes, or null if it is not there. */
  sizeOf(relPath: string): Promise<number | null>;
  /** The size of the regular file an upload reads from `uri` (`uriOf`), or null if none is there. */
  sizeOfUri(uri: string): Promise<number | null>;
  /** Puts a stored file back in the capture folder. */
  moveBack(relPath: string, tmpPath: string): Promise<void>;
  /** Removes a capture's temporary file if it is there; refuses (`UNKNOWN`) any path `isCaptureTmp` does not accept. */
  discardTemp(tmpPath: string): Promise<void>;
  /** Removes the file if it is there; nothing if it is not. */
  remove(relPath: string): Promise<void>;
  /** Where the file is in this launch of the app. */
  uriOf(relPath: string): string;
}

declare const fencedBrand: unique symbol;

/**
 * A view whose writes are fenced by a lease. Only `fencedBy` makes one, so a
 * function that must write under a lease can ask for this type and cannot be
 * handed the unfenced view by mistake.
 */
export interface FencedOutboxView extends OutboxOwnerView {
  readonly [fencedBrand]: true;
}

/** What one person sees of the outbox: the shared port, bound to their reports. */
export interface OutboxOwnerView extends OutboxStore<NativeFile> {
  /**
   * Keeps a capture's file before any entry may point at it: moved into the
   * outbox's folder and recorded. Saving the same media again returns what
   * was kept. If the row cannot be written the recording is not deleted: it
   * goes back to `tmpPath` (or stays where it landed) for a later retry.
   */
  saveFile(
    mediaId: string,
    reportId: string,
    tmpPath: string,
    mime: string,
  ): Promise<NativeFile>;
  /** This person's reports still to go out, oldest first. */
  pending(): Promise<OutboxEntry[]>;
  /**
   * The same view for a run that holds the lease: every write checks first,
   * in its own transaction, that the lease is still this run's, and writes
   * nothing if it is not.
   */
  fencedBy(fence: WriteFence): FencedOutboxView;
}

export interface SqliteOutboxStore {
  /** The port, for one person. Nothing else of this store gives out a report. */
  forOwner(ownerId: string): OutboxOwnerView;
  /**
   * How many reports people other than `ownerId` left waiting on this phone —
   * only a count: they go out with their author's session.
   */
  othersWaiting(ownerId: string): Promise<number>;
  /** How many reports are waiting on this phone, whoever's they are. */
  waitingCount(): Promise<number>;
  /**
   * The ONE time an entry changes owner: reports kept under an account's own id belong to the person the server now says
   * that account holds (she keys everything by the person, so a new phone or a new account is still hers). Only what
   * `fromOwner` kept moves, to `toOwner`, in one transaction; the count says how many.
   */
  adoptOwner(fromOwner: string, toOwner: string): Promise<number>;
  /** Rows that could not be read. They stay on disk, untouched. */
  damagedCount(): Promise<number>;
}

/** An attempt to touch a report that is someone else's. Nothing was read, written or deleted. */
export class NotYourReportError extends AppError {
  constructor() {
    // `UNKNOWN`: to the shared logic a store fault is "retry later", never a refusal of the report.
    super('UNKNOWN', MESSAGE_NOT_YOURS);
    this.name = 'NotYourReportError';
  }
}

const LOG_SCOPE = 'outbox';
/** A type no report accepts is still kept: the server refuses it and the resident is told (`SkipReason`). */
const UNKNOWN_EXTENSION = 'bin';
/** Media ids come from `crypto.randomUUID`; nothing else may become part of a path. */
const SAFE_MEDIA_ID = /^[A-Za-z0-9_-]+$/;

const MESSAGE_FILE_NOT_STORED = 'El archivo no quedó guardado en el teléfono.';
const MESSAGE_EMPTY_FILE = 'El archivo quedó vacío en el teléfono.';
const MESSAGE_BAD_MEDIA_ID = 'El archivo no tiene un nombre válido.';
const MESSAGE_OTHER_REPORT = 'Ese archivo ya es de otro reporte.';
const MESSAGE_OWNER_CHANGED = 'Un reporte no cambia de autor.';
const MESSAGE_ASYNC_CHANGE = 'Un cambio de la bandeja no puede esperar.';
const MESSAGE_NOT_YOURS = 'Ese reporte es de otra persona.';
const MESSAGE_ALREADY_SAVED = 'Ese reporte ya está guardado.';
const MESSAGE_LEASE_LOST = 'Otro envío tomó el turno; no se escribe nada.';
const MESSAGE_NOT_A_CAPTURE = 'Esa ruta no es la de una captura.';
const MESSAGE_SHORT_STORED =
  'El archivo guardado quedó incompleto y no hay otra copia de la captura.';
const MESSAGE_ROW_NOT_SAVED =
  'La grabación sigue en el teléfono, pero no se pudo registrar. Intenta de nuevo.';

function unreadable(reportId: unknown): AppError {
  return new AppError(
    'UNKNOWN',
    `La entrada ${String(reportId)} no se pudo leer; se deja guardada.`,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Enough of an entry for the shared logic to work on; anything less is set aside. */
function asEntry(value: unknown): OutboxEntry | null {
  if (!isRecord(value) || !isRecord(value.submission)) return null;
  const { submission } = value;
  const shaped =
    typeof value.ownerId === 'string' &&
    typeof value.stage === 'string' &&
    Array.isArray(value.media) &&
    typeof submission.id === 'string' &&
    typeof submission.capturedAt === 'string' &&
    typeof submission.reportDate === 'string';
  return shaped ? (value as unknown as OutboxEntry) : null;
}

/** The entry in a row, or null if the row is damaged or names another report. */
function entryOf(row: SqlRow): OutboxEntry | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(row.entry_json));
  } catch {
    return null;
  }
  const entry = asEntry(parsed);
  return entry && entry.submission.id === row.report_id ? entry : null;
}

/** The media that still need their file on the phone: not sent and not left out. */
function needingFile(entry: OutboxEntry): OutboxMedia[] {
  return entry.media.filter(media => !media.uploaded && !media.skipped);
}

/** The extension a file is kept with, from its type; `bin` when no report accepts the type. */
function extensionOf(mime: string): string {
  return (
    mediaExtension(MediaKind.AUDIO, mime) ??
    mediaExtension(MediaKind.PHOTO, mime) ??
    UNKNOWN_EXTENSION
  );
}

const ENTRY_COLUMNS =
  'report_id, owner_id, stage, captured_at, report_date, entry_json, updated_at';

enum Lookup {
  ABSENT = 'absent',
  UNREADABLE = 'unreadable',
}

export function createSqliteOutboxStore(
  db: SqlDb,
  files: OnsiteFiles,
  now: () => Date = () => new Date(),
): SqliteOutboxStore {
  /** Entries in send order; damaged rows are logged and left where they are. */
  function readEntries(
    where = '',
    params: readonly SqlValue[] = [],
  ): OutboxEntry[] {
    const { rows } = db.execute(
      `SELECT report_id, entry_json FROM outbox_entries ${where} ORDER BY captured_at, report_id`,
      params,
    );
    return rows.flatMap(row => {
      const entry = entryOf(row);
      if (entry) return [entry];
      logger.error(LOG_SCOPE, unreadable(row.report_id));
      return [];
    });
  }

  function readOne(reportId: string): OutboxEntry | Lookup {
    const [row] = db.execute(
      'SELECT report_id, entry_json FROM outbox_entries WHERE report_id = ?',
      [reportId],
    ).rows;
    if (!row) return Lookup.ABSENT;
    return entryOf(row) ?? Lookup.UNREADABLE;
  }

  /** Who a report belongs to, from its row; null if there is no such report (yet). */
  function ownerOfReport(reportId: string): string | null {
    const [row] = db.execute(
      'SELECT owner_id FROM outbox_entries WHERE report_id = ?',
      [reportId],
    ).rows;
    return row ? String(row.owner_id) : null;
  }

  /** Every media the entry newly points at must have its file recorded, for this report. */
  function assertFilesStored(
    entry: OutboxEntry,
    alreadyThere: ReadonlySet<string>,
  ): void {
    for (const media of needingFile(entry)) {
      if (alreadyThere.has(media.id)) continue;
      const [row] = db.execute(
        'SELECT report_id FROM outbox_files WHERE media_id = ?',
        [media.id],
      ).rows;
      if (!row || row.report_id !== entry.submission.id) {
        throw new AppError('UNKNOWN', MESSAGE_FILE_NOT_STORED);
      }
    }
  }

  function insertEntry(entry: OutboxEntry): void {
    db.execute(
      `INSERT INTO outbox_entries (${ENTRY_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.submission.id,
        entry.ownerId,
        entry.stage,
        entry.submission.capturedAt,
        entry.submission.reportDate,
        JSON.stringify(entry),
        now().toISOString(),
      ],
    );
  }

  /** The owner column is never rewritten: it is not in the statement. */
  function updateEntry(entry: OutboxEntry): void {
    db.execute(
      `UPDATE outbox_entries SET
         stage = ?, captured_at = ?, report_date = ?, entry_json = ?, updated_at = ?
       WHERE report_id = ?`,
      [
        entry.stage,
        entry.submission.capturedAt,
        entry.submission.reportDate,
        JSON.stringify(entry),
        now().toISOString(),
        entry.submission.id,
      ],
    );
  }

  function nativeFile(row: SqlRow): NativeFile {
    return {
      uri: files.uriOf(String(row.rel_path)),
      size: Number(row.size_bytes),
      mime: String(row.mime),
    };
  }

  function fileRow(mediaId: string): SqlRow | undefined {
    return db.execute(
      'SELECT media_id, report_id, rel_path, mime, size_bytes FROM outbox_files WHERE media_id = ?',
      [mediaId],
    ).rows[0];
  }

  async function forgetFile(relPath: string): Promise<void> {
    try {
      await files.remove(relPath);
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  function view(ownerId: string, fence: WriteFence | null): OutboxOwnerView {
    /** First thing in every write transaction of a fenced view. */
    function assertLeaseHeld(): void {
      if (fence && !fence.holds()) {
        throw new AppError('UNKNOWN', MESSAGE_LEASE_LOST);
      }
    }

    function assertMine(reportOwner: string | null): void {
      if (reportOwner !== null && reportOwner !== ownerId) {
        throw new NotYourReportError();
      }
    }

    /** The stored file's row, if the media belongs to a report that is not someone else's. */
    function ownFileRow(mediaId: string): SqlRow | undefined {
      const row = fileRow(mediaId);
      if (row) assertMine(ownerOfReport(String(row.report_id)));
      return row;
    }

    return {
      list: async () => readEntries('WHERE owner_id = ?', [ownerId]),

      pending: async () =>
        readEntries('WHERE owner_id = ?', [ownerId]).filter(isWaiting),

      fencedBy: next => view(ownerId, next) as FencedOutboxView,

      save: async entry => {
        if (entry.ownerId !== ownerId) throw new NotYourReportError();
        db.transaction(() => {
          assertLeaseHeld();
          // Insert only: a report is created once, then changed by `update`.
          // Whatever is there (a damaged row may still be someone's report) is never written over.
          if (readOne(entry.submission.id) !== Lookup.ABSENT) {
            throw new AppError('UNKNOWN', MESSAGE_ALREADY_SAVED);
          }
          assertFilesStored(entry, new Set());
          insertEntry(entry);
        });
      },

      update: async (reportId, change) => {
        db.transaction(() => {
          assertLeaseHeld();
          const entry = readOne(reportId);
          if (entry === Lookup.ABSENT) return;
          assertMine(ownerOfReport(reportId));
          if (entry === Lookup.UNREADABLE) throw unreadable(reportId);
          const before = new Set(entry.media.map(media => media.id));
          const outcome: unknown = change(entry);
          // Changes after an await would land on an entry already written.
          if (isThenable(outcome)) {
            throw new AppError('UNKNOWN', MESSAGE_ASYNC_CHANGE);
          }
          if (entry.ownerId !== ownerId || entry.submission.id !== reportId) {
            throw new AppError('UNKNOWN', MESSAGE_OWNER_CHANGED);
          }
          assertFilesStored(entry, before);
          updateEntry(entry);
        });
      },

      remove: async reportId => {
        const leftovers = db.transaction(() => {
          assertLeaseHeld();
          const [row] = db.execute(
            'SELECT report_id, owner_id, stage, entry_json FROM outbox_entries WHERE report_id = ?',
            [reportId],
          ).rows;
          if (!row) return null;
          assertMine(String(row.owner_id));
          const entry = entryOf(row);
          if (row.stage !== SyncStage.DONE || entry?.stage !== SyncStage.DONE) {
            // Only sent reports are ever dropped (`pruneOutbox`); this one has no other copy.
            logger.error(
              LOG_SCOPE,
              new AppError(
                'UNKNOWN',
                `No se borra ${reportId}: no se ha enviado.`,
              ),
            );
            return null;
          }
          // Only the files of media the report says are done with: a file that
          // is still waiting for its send is not this removal's to delete.
          const done = new Set(
            entry.media
              .filter(media => media.uploaded || media.skipped)
              .map(media => media.id),
          );
          return db
            .execute(
              'SELECT media_id, rel_path FROM outbox_files WHERE report_id = ?',
              [reportId],
            )
            .rows.filter(file => done.has(String(file.media_id)));
        });
        if (leftovers === null) return;
        // Files a phone killed mid-run left behind; the entry goes only once they are gone,
        // so a later prune finishes what this one could not.
        for (const file of leftovers) {
          try {
            await files.remove(String(file.rel_path));
          } catch (err) {
            logger.error(LOG_SCOPE, err);
            return;
          }
        }
        db.transaction(() => {
          assertLeaseHeld();
          const [row] = db.execute(
            'SELECT stage FROM outbox_entries WHERE report_id = ?',
            [reportId],
          ).rows;
          // A capture that arrived meanwhile put it back in the queue.
          if (row?.stage !== SyncStage.DONE) return;
          leftovers.forEach(file =>
            db.execute('DELETE FROM outbox_files WHERE media_id = ?', [
              String(file.media_id),
            ]),
          );
          db.execute(
            'DELETE FROM outbox_entries WHERE report_id = ? AND stage = ?',
            [reportId, SyncStage.DONE],
          );
        });
      },

      readBlob: async mediaId => {
        const row = ownFileRow(mediaId);
        if (!row) return null;
        // The phone lost it, or a power cut left it short: the shared logic
        // sends the report without it, and says so. Never a truncated upload.
        const size = await files.sizeOf(String(row.rel_path));
        if (size === null || size !== Number(row.size_bytes)) return null;
        return nativeFile(row);
      },

      removeBlob: async mediaId => {
        const row = ownFileRow(mediaId);
        if (!row) return;
        db.transaction(assertLeaseHeld);
        try {
          await files.remove(String(row.rel_path));
        } catch (err) {
          // Already sent: the row stays and goes with its report when it is pruned.
          logger.error(LOG_SCOPE, err);
          return;
        }
        db.transaction(() => {
          assertLeaseHeld();
          db.execute('DELETE FROM outbox_files WHERE media_id = ?', [mediaId]);
        });
      },

      saveFile: async (mediaId, reportId, tmpPath, mime) => {
        if (!SAFE_MEDIA_ID.test(mediaId)) {
          throw new AppError('UNKNOWN', MESSAGE_BAD_MEDIA_ID);
        }
        // Before anything is read, moved or deleted: only a file the app itself
        // put in the capture folder is a capture. Anything else — a folder, a
        // parent, an alias of a stored file — would be deleted by the cleanup.
        if (!files.isCaptureTmp(tmpPath)) {
          throw new AppError('UNKNOWN', MESSAGE_NOT_A_CAPTURE);
        }
        assertMine(ownerOfReport(reportId));
        const existing = ownFileRow(mediaId);
        if (existing) {
          if (existing.report_id !== reportId) {
            throw new AppError('UNKNOWN', MESSAGE_OTHER_REPORT);
          }
          const size = await files.sizeOf(String(existing.rel_path));
          if (size !== null && size === Number(existing.size_bytes)) {
            // Stored and whole: the new temporary file is now redundant.
            try {
              await files.discardTemp(tmpPath);
            } catch (err) {
              logger.error(LOG_SCOPE, err);
            }
            return nativeFile(existing);
          }
          // Recorded, but its file is gone or short (a power cut). The row's
          // size is the truth: only a capture still in its temporary file may
          // replace it. Without one, whatever is there is left untouched
          // (and `readBlob` keeps saying it is missing, so the person is told).
          if (!(await files.hasTemp(tmpPath))) {
            throw new AppError('UNKNOWN', MESSAGE_SHORT_STORED);
          }
        }
        const saved = await files.saveFrom(tmpPath, mediaId, extensionOf(mime));
        if (saved.size <= 0) {
          await forgetFile(saved.relPath);
          throw new AppError('UNKNOWN', MESSAGE_EMPTY_FILE);
        }
        try {
          db.transaction(() => {
            assertLeaseHeld();
            if (existing) {
              db.execute('DELETE FROM outbox_files WHERE media_id = ?', [
                mediaId,
              ]);
            }
            db.execute(
              'INSERT INTO outbox_files (media_id, report_id, rel_path, mime, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
              [
                mediaId,
                reportId,
                saved.relPath,
                mime,
                saved.size,
                now().toISOString(),
              ],
            );
          });
        } catch (err) {
          // The row did not go in (a full phone writes the WAL, not the move):
          // this file may be the only copy of the recording, so it is never
          // deleted. It goes back to the capture folder; if that fails it
          // stays in the outbox's folder, and the retry finds it.
          try {
            await files.moveBack(saved.relPath, tmpPath);
          } catch (moveErr) {
            logger.error(LOG_SCOPE, moveErr);
          }
          logger.error(LOG_SCOPE, err);
          throw new AppError('UNKNOWN', MESSAGE_ROW_NOT_SAVED, { cause: err });
        }
        return { uri: files.uriOf(saved.relPath), size: saved.size, mime };
      },
    };
  }

  function waitingEntries(where: string, params: readonly SqlValue[]) {
    return readEntries(where, params).filter(isWaiting);
  }

  return {
    forOwner: ownerId => view(ownerId, null),

    othersWaiting: async ownerId =>
      waitingEntries('WHERE owner_id <> ?', [ownerId]).length,

    waitingCount: async () => waitingEntries('', []).length,

    adoptOwner: async (fromOwner, toOwner) => {
      if (fromOwner === toOwner) return 0;
      let moved = 0;
      db.transaction(() => {
        for (const entry of readEntries('WHERE owner_id = ?', [fromOwner])) {
          const adopted = { ...entry, ownerId: toOwner };
          db.execute(
            'UPDATE outbox_entries SET owner_id = ?, entry_json = ?, updated_at = ? WHERE report_id = ?',
            [
              toOwner,
              JSON.stringify(adopted),
              now().toISOString(),
              entry.submission.id,
            ],
          );
          moved += 1;
        }
      });
      return moved;
    },

    damagedCount: async () =>
      db
        .execute('SELECT report_id, entry_json FROM outbox_entries')
        .rows.filter(row => entryOf(row) === null).length,
  };
}
