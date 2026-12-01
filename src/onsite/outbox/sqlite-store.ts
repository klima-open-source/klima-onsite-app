/**
 * The outbox on the phone: `onsite.db` behind the shared logic's port
 * (`OutboxStore`), so `syncOutbox` and `pruneOutbox` run here unchanged, as
 * they do over IndexedDB in the browser (spec §5.3).
 *
 * The entry is kept whole as JSON; its owner, stage and dates are copied to
 * columns to query by. Files live on disk (`OnsiteFiles`) and the database
 * keeps their path relative to the documents folder.
 *
 * What this store adds to the port, because a report has no other copy:
 * - every read-modify-write is one SQLite transaction, so a capture the
 *   resident adds during a run is never written over;
 * - an entry is never written pointing at a file that is not stored;
 * - an entry never changes owner, and an entry not yet sent is never removed;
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
import { isThenable } from './sql';
import type { SqlDb, SqlRow, SqlValue } from './sql';

/** A stored photo or voice note, as the native gateway sends it: `{ uri, type: mime, name }`. */
export interface NativeFile extends StoredFile {
  readonly uri: string;
  readonly mime: string;
}

/** The outbox's folder on disk. Paths are relative to the app's documents folder. */
export interface OnsiteFiles {
  /** Moves a capture out of its temporary folder into the outbox's. */
  saveFrom(
    tmpPath: string,
    mediaId: string,
    extension: string,
  ): Promise<{ relPath: string; size: number }>;
  exists(relPath: string): Promise<boolean>;
  /** Removes the file if it is there; nothing if it is not. */
  remove(relPath: string): Promise<void>;
  /** Where the file is in this launch of the app. */
  uriOf(relPath: string): string;
}

export interface SqliteOutboxStore extends OutboxStore<NativeFile> {
  /**
   * Keeps a capture's file before any entry may point at it: moved into the
   * outbox's folder and recorded. Saving the same media again returns what
   * was kept.
   */
  saveFile(
    mediaId: string,
    reportId: string,
    tmpPath: string,
    mime: string,
  ): Promise<NativeFile>;
  /** `ownerId`'s reports still to go out, oldest first. */
  pending(ownerId: string): Promise<OutboxEntry[]>;
  /**
   * How many reports other people left waiting on this phone — only a count:
   * they go out with their author's session, and nobody else reads them.
   * With no one signed in, every waiting report counts.
   */
  othersWaiting(ownerId: string | null): Promise<number>;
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

  function write(entry: OutboxEntry): void {
    db.execute(
      `INSERT INTO outbox_entries (${ENTRY_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (report_id) DO UPDATE SET
         owner_id = excluded.owner_id,
         stage = excluded.stage,
         captured_at = excluded.captured_at,
         report_date = excluded.report_date,
         entry_json = excluded.entry_json,
         updated_at = excluded.updated_at`,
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

  return {
    list: async () => readEntries(),

    save: async entry => {
      db.transaction(() => {
        const previous = readOne(entry.submission.id);
        // A damaged row may still be someone's report: never written over.
        if (previous === Lookup.UNREADABLE) {
          throw unreadable(entry.submission.id);
        }
        const before = previous === Lookup.ABSENT ? null : previous;
        if (before && before.ownerId !== entry.ownerId) {
          throw new AppError('UNKNOWN', MESSAGE_OWNER_CHANGED);
        }
        assertFilesStored(
          entry,
          new Set(before ? before.media.map(media => media.id) : []),
        );
        write(entry);
      });
    },

    update: async (reportId, change) => {
      db.transaction(() => {
        const entry = readOne(reportId);
        if (entry === Lookup.ABSENT) return;
        if (entry === Lookup.UNREADABLE) throw unreadable(reportId);
        const ownerId = entry.ownerId;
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
        write(entry);
      });
    },

    remove: async reportId => {
      const leftovers = db.transaction(() => {
        const [row] = db.execute(
          'SELECT stage FROM outbox_entries WHERE report_id = ?',
          [reportId],
        ).rows;
        if (!row) return null;
        if (row.stage !== SyncStage.DONE) {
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
        return db.execute(
          'SELECT media_id, rel_path FROM outbox_files WHERE report_id = ?',
          [reportId],
        ).rows;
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
      const row = fileRow(mediaId);
      if (!row) return null;
      // The phone lost it: the shared logic sends the report without it, and says so.
      if (!(await files.exists(String(row.rel_path)))) return null;
      return nativeFile(row);
    },

    removeBlob: async mediaId => {
      const row = fileRow(mediaId);
      if (!row) return;
      try {
        await files.remove(String(row.rel_path));
      } catch (err) {
        // Already sent: the row stays and goes with its report when it is pruned.
        logger.error(LOG_SCOPE, err);
        return;
      }
      db.execute('DELETE FROM outbox_files WHERE media_id = ?', [mediaId]);
    },

    saveFile: async (mediaId, reportId, tmpPath, mime) => {
      if (!SAFE_MEDIA_ID.test(mediaId)) {
        throw new AppError('UNKNOWN', MESSAGE_BAD_MEDIA_ID);
      }
      const existing = fileRow(mediaId);
      if (existing) {
        if (existing.report_id !== reportId) {
          throw new AppError('UNKNOWN', MESSAGE_OTHER_REPORT);
        }
        if (await files.exists(String(existing.rel_path))) {
          return nativeFile(existing);
        }
        // Recorded, but its file is gone (a save cut short): saved again below.
        db.execute('DELETE FROM outbox_files WHERE media_id = ?', [mediaId]);
      }
      const saved = await files.saveFrom(tmpPath, mediaId, extensionOf(mime));
      if (saved.size <= 0) {
        await forgetFile(saved.relPath);
        throw new AppError('UNKNOWN', MESSAGE_EMPTY_FILE);
      }
      try {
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
      } catch (err) {
        await forgetFile(saved.relPath);
        throw err;
      }
      return { uri: files.uriOf(saved.relPath), size: saved.size, mime };
    },

    pending: async ownerId =>
      readEntries('WHERE owner_id = ?', [ownerId]).filter(isWaiting),

    othersWaiting: async ownerId =>
      (ownerId === null
        ? readEntries()
        : readEntries('WHERE owner_id <> ?', [ownerId])
      ).filter(isWaiting).length,
  };
}
