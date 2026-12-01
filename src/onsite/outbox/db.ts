/**
 * `onsite.db`: Klima's own SQLite file, where the outbox lives on the phone.
 * Never `zentrack.db`, the attendance module's: a separate file and a separate
 * connection, so neither can migrate, lock or lose the other's data.
 *
 * Opened on demand (`openOnsiteDb`), never when the app starts: a phone that
 * only marks attendance never creates it.
 */
import { open } from '@op-engineering/op-sqlite';
import { sqlDbOver } from './sql';
import type { SqlDb } from './sql';

const ONSITE_DB_NAME = 'onsite.db';

/**
 * Per connection, before anything else (WAL cannot be turned on inside a
 * transaction). `synchronous = FULL`: a commit is on disk before it returns,
 * so a report shown as saved survives the phone dying right after. The busy
 * wait lets a second runtime wait out a short write instead of failing.
 */
const CONNECTION_PRAGMAS: readonly string[] = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = FULL',
  'PRAGMA busy_timeout = 5000',
];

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
    CONNECTION_PRAGMAS.forEach(pragma => db.execute(pragma));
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
