/**
 * `onsite.db`: Klima's own SQLite file, where the outbox lives on the phone.
 * Never `zentrack.db`, the attendance module's: a separate file and a separate
 * connection, so neither can migrate, lock or lose the other's data.
 *
 * Opened on demand (`openOnsiteDb`), never when the app starts: a phone that
 * only marks attendance never creates it.
 */
import { open } from '@op-engineering/op-sqlite';
import { AppError } from '~/core/errors';
import { logger } from '~/core/logger';
import { sqlDbOver } from './sql';
import type { SqlDb } from './sql';

const ONSITE_DB_NAME = 'onsite.db';

/**
 * Per connection, before anything else (WAL cannot be turned on inside a
 * transaction). `synchronous = FULL`: a commit is on disk before it returns,
 * so a report shown as saved survives the phone dying right after. The busy
 * wait lets a second runtime wait out a short write instead of failing.
 */
const PRAGMA_JOURNAL_WAL = 'PRAGMA journal_mode = WAL';
const JOURNAL_MODE_WAL = 'wal';
const PRAGMA_BUSY_TIMEOUT = 'PRAGMA busy_timeout = 5000';
const PRAGMA_SYNCHRONOUS_FULL = 'PRAGMA synchronous = FULL';

interface Migration {
  version: number;
  /** One statement each. */
  statements: readonly string[];
}

/**
 * Numbered, applied in order, each in its own transaction with its version.
 *
 * **A migration only adds** — tables, columns, indexes. It never drops,
 * deletes, renames or rewrites rows: the attendance module's migrations once
 * deleted unsent check-ins, and a report waiting on a phone has no other copy.
 * A shipped migration is never edited; a change is a new one at the end.
 * `onsite-db.test.ts` checks all of it.
 */
//
// What a shipped migration freezes, and so what a later one must work around:
// - the `stage` CHECK of `outbox_entries` cannot be altered in place. A new
//   stage needs a new table, `INSERT … SELECT` from the old one, and the code
//   switched to it — all of it add-only: the old table is never dropped.
// - a derived column added later (copied out of `entry_json` to query by) must
//   be recomputable from `entry_json`, which stays the source of truth.
const MIGRATIONS: readonly Migration[] = [
  {
    // Spec §5.3. The entry is kept whole as JSON (the shared logic works on
    // `OutboxEntry`); the other columns are copies to query by. The stages are
    // `SyncStage`'s values, frozen here as this migration shipped.
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS outbox_entries (
        report_id   TEXT PRIMARY KEY,
        owner_id    TEXT NOT NULL,
        stage       TEXT NOT NULL CHECK (stage IN ('pendiente', 'guardado', 'enviado', 'rechazado')),
        captured_at TEXT NOT NULL,
        report_date TEXT NOT NULL,
        entry_json  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS outbox_entries_owner_stage_idx ON outbox_entries (owner_id, stage)',
      `CREATE TABLE IF NOT EXISTS outbox_files (
        media_id    TEXT PRIMARY KEY,
        report_id   TEXT NOT NULL,
        rel_path    TEXT NOT NULL,
        mime        TEXT NOT NULL,
        size_bytes  INTEGER NOT NULL CHECK (size_bytes > 0),
        created_at  TEXT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS outbox_files_report_idx ON outbox_files (report_id)',
      'CREATE TABLE IF NOT EXISTS onsite_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    ],
  },
  {
    // The farm-entry record (`src/onsite/presence/`). The queue keeps the fact
    // and what goes with it: who, which farm, which way, when, the radius the
    // phone judged by, whether a departure was seen (`exit_observed`, settled
    // before the fact is queued and never changed: the server keeps the first
    // claim) and the clock and simulation signals — never a position,
    // an accuracy or a distance (`presence-store.test.ts` pins its columns).
    // The kinds are the shared `PresenceKind`'s values (the server's), frozen
    // here. The catalog keeps each farm's own point (company data, not a
    // person's), per person, as the server gave it.
    version: 2,
    statements: [
      `CREATE TABLE IF NOT EXISTS presence_events (
        id          TEXT PRIMARY KEY,
        owner_id    TEXT NOT NULL,
        farm_id     TEXT NOT NULL,
        kind        TEXT NOT NULL CHECK (kind IN ('llegada', 'salida')),
        occurred_at TEXT NOT NULL,
        radius_m    INTEGER CHECK (radius_m BETWEEN 100 AND 2000),
        mocked      INTEGER CHECK (mocked IN (0, 1)),
        elapsed_ms  INTEGER CHECK (elapsed_ms >= 0),
        boot_count  INTEGER CHECK (boot_count >= 0),
        auto_time   INTEGER CHECK (auto_time IN (0, 1)),
        exit_observed INTEGER CHECK (exit_observed IN (0, 1))
      )`,
      'CREATE INDEX IF NOT EXISTS presence_events_owner_occurred_idx ON presence_events (owner_id, occurred_at)',
      `CREATE TABLE IF NOT EXISTS presence_farms (
        owner_id  TEXT NOT NULL,
        farm_id   TEXT NOT NULL,
        code      TEXT NOT NULL,
        latitude  REAL NOT NULL,
        longitude REAL NOT NULL,
        radius_m  REAL NOT NULL,
        PRIMARY KEY (owner_id, farm_id)
      )`,
    ],
  },
  {
    // «Foto del día» (`src/onsite/photo-day/`). A frame waiting to go out, with the person it was taken for: the
    // queue is the person's, and a frame only ever goes out with that person's session. The photo is a file in the
    // outbox's folder (`rel_path`, relative to the documents folder). The columns are the fact and nothing else: who,
    // which point, how it was framed, when — never a position. `captured_on` is the Bogotá day, to know what the
    // person has already taken today. The framings are the shared `PhotoFraming`'s values, frozen here.
    version: 3,
    statements: [
      `CREATE TABLE IF NOT EXISTS photo_frame_queue (
        id          TEXT PRIMARY KEY,
        owner_id    TEXT NOT NULL,
        project_id  TEXT NOT NULL,
        point_id    TEXT NOT NULL,
        framing     TEXT NOT NULL CHECK (framing IN ('same', 'different')),
        captured_at TEXT NOT NULL,
        captured_on TEXT NOT NULL,
        rel_path    TEXT NOT NULL,
        mime        TEXT NOT NULL,
        size_bytes  INTEGER NOT NULL CHECK (size_bytes > 0)
      )`,
      'CREATE INDEX IF NOT EXISTS photo_frame_queue_owner_idx ON photo_frame_queue (owner_id, captured_at)',
    ],
  },
  {
    // «Foto del día», second step: a frame the server refused for good stays on the phone with the reason
    // (`refused_reason`, a `PhotoRefusal` value) until the person lets it go, and a resident may ask for a frame to
    // become the point's reference photo (`use_as_reference`). Only adds columns.
    version: 4,
    statements: [
      'ALTER TABLE photo_frame_queue ADD COLUMN refused_reason TEXT',
      'ALTER TABLE photo_frame_queue ADD COLUMN use_as_reference INTEGER NOT NULL DEFAULT 0',
    ],
  },
  {
    // «Inventario hablado» (`src/onsite/inventory/`). A recording of stock movements waiting to go out, with the person
    // it was made for: the queue is the person's, and a recording only ever goes out with that person's session — the
    // frames' rule. The audio is a file in the outbox's folder (`rel_path`, relative to the documents folder); the
    // columns are the fact and nothing else: who, when it was said, where the file is — never a position, and never
    // what was said (nothing is transcribed on the phone). `refused_reason` is a `DictationRefusal` value, set when the
    // server said no for good: the recording stays, with the reason, until the person lets it go.
    version: 5,
    statements: [
      `CREATE TABLE IF NOT EXISTS dictation_queue (
        id          TEXT PRIMARY KEY,
        owner_id    TEXT NOT NULL,
        spoken_at   TEXT NOT NULL,
        rel_path    TEXT NOT NULL,
        mime        TEXT NOT NULL,
        size_bytes  INTEGER NOT NULL CHECK (size_bytes > 0),
        refused_reason TEXT
      )`,
      'CREATE INDEX IF NOT EXISTS dictation_queue_owner_idx ON dictation_queue (owner_id, spoken_at)',
    ],
  },
];

const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

function userVersion(db: SqlDb): number {
  const value = db.execute('PRAGMA user_version').rows[0]?.user_version;
  return typeof value === 'number' ? value : 0;
}

/**
 * Brings `db` up to `toVersion` (the latest by default). Each migration and
 * its version commit together, so a phone that dies half-way is left at the
 * version before and runs that migration whole the next time. A database from
 * a newer version of the app is left as it is: it only ever has more columns.
 */
export function migrateOnsiteDb(db: SqlDb, toVersion = LATEST_VERSION): void {
  const current = userVersion(db);
  if (current >= LATEST_VERSION) return;
  for (const migration of MIGRATIONS) {
    if (migration.version <= current || migration.version > toVersion) {
      continue;
    }
    db.transaction(() => {
      migration.statements.forEach(statement => db.execute(statement));
      // A pragma takes no bound parameters; the version is a number from this file.
      db.execute(`PRAGMA user_version = ${migration.version}`);
    });
  }
}

/** One connection per JavaScript runtime: two in one thread would wait on each other's lock. */
let opened: SqlDb | null = null;

/** `onsite.db`, opened and migrated, the same connection every time it is asked for. */
export function openOnsiteDb(): SqlDb {
  if (opened) return opened;
  const handle = open({ name: ONSITE_DB_NAME });
  try {
    const db = sqlDbOver(
      (sql, params) => handle.executeSync(sql, [...params]).rows,
    );
    // The wait first: switching to WAL needs a lock, and a second runtime
    // opening at the same moment must wait for it instead of failing.
    db.execute(PRAGMA_BUSY_TIMEOUT);
    // Without WAL a commit still survives, but a second runtime blocks the first more often.
    const journal = db.execute(PRAGMA_JOURNAL_WAL).rows[0]?.journal_mode;
    if (String(journal).toLowerCase() !== JOURNAL_MODE_WAL) {
      logger.error(
        'outbox',
        new AppError(
          'UNKNOWN',
          `onsite.db no quedó en WAL: ${String(journal)}.`,
        ),
      );
    }
    db.execute(PRAGMA_SYNCHRONOUS_FULL);
    migrateOnsiteDb(db);
    opened = db;
    return db;
  } catch (err) {
    // A half-opened handle must not look open: a retry runs everything again.
    try {
      handle.close();
    } catch {
      // Nothing more to do with a handle that will not close.
    }
    throw err;
  }
}
