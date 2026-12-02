/**
 * @jest-environment node
 */
import path from 'path';
import { SyncStage } from '~/features/reports/outbox';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb, SqlValue } from '../../../src/onsite/outbox/sql';
import {
  nodeOpSqliteHandle,
  openNodeSqlite,
  tempDir,
} from '../../../test-support/node-sqlite';
import type { FakeOpSqliteHandle } from '../../../test-support/node-sqlite';

// The attendance module's migrations once deleted unsent check-ins
// (src/facial/services/DatabaseService.ts, v1 and v4–v13). These tests are why
// that can never happen to a report in onsite.db.

function freshDb(): SqlDb {
  return openNodeSqlite(path.join(tempDir(), 'onsite.db')).db;
}

function versionOf(db: SqlDb): number {
  return Number(db.execute('PRAGMA user_version').rows[0]?.user_version);
}

/** The whole schema, as SQLite keeps it. */
function schemaOf(db: SqlDb): string[] {
  return db
    .execute(
      "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .rows.map(row => `${row.type} ${row.name}: ${row.sql}`);
}

function columnsOf(db: SqlDb, table: string): string[] {
  return db
    .execute(`PRAGMA table_info(${table})`)
    .rows.map(row => String(row.name));
}

/** Every statement a migration run sends, in order. */
function recording(db: SqlDb): { db: SqlDb; statements: string[] } {
  const statements: string[] = [];
  return {
    statements,
    db: {
      execute: (sql, params) => {
        statements.push(sql);
        return db.execute(sql, params);
      },
      transaction: work => db.transaction(work),
    },
  };
}

/** How many migrations exist: the version a fresh database ends at. */
function latestVersion(): number {
  const db = freshDb();
  migrateOnsiteDb(db);
  return versionOf(db);
}

const ENTRY_COLUMNS =
  'report_id, owner_id, stage, captured_at, report_date, entry_json, updated_at';

function insertEntry(db: SqlDb, id: string, stage: string, owner = 'ana') {
  const params: SqlValue[] = [
    id,
    owner,
    stage,
    '2026-12-01T12:00:00.000Z',
    '2026-12-01',
    JSON.stringify({ id, stage, words: 'Hoy éramos 4.' }),
    '2026-12-01T12:00:01.000Z',
  ];
  db.execute(
    `INSERT INTO outbox_entries (${ENTRY_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    params,
  );
}

/** Columns only ever get added, so a v1-shaped row is valid at every later version. */
function seed(db: SqlDb): void {
  insertEntry(db, 'pending', SyncStage.PENDING);
  insertEntry(db, 'saved', SyncStage.SAVED);
  insertEntry(db, 'rejected', SyncStage.REJECTED);
  insertEntry(db, 'sent', SyncStage.DONE);
  insertEntry(db, 'someone-else', SyncStage.PENDING, 'beto');
  db.execute(
    'INSERT INTO outbox_files (media_id, report_id, rel_path, mime, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      'm1',
      'pending',
      'onsite/media/m1.m4a',
      'audio/mp4',
      1234,
      '2026-12-01T12:00:00.000Z',
    ],
  );
  db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
    'attendance_link:ana',
    '7',
  ]);
}

function v1Rows(db: SqlDb) {
  return {
    entries: db.execute(
      `SELECT ${ENTRY_COLUMNS} FROM outbox_entries ORDER BY report_id`,
    ).rows,
    files: db.execute(
      'SELECT media_id, report_id, rel_path, mime, size_bytes, created_at FROM outbox_files ORDER BY media_id',
    ).rows,
    kv: db.execute('SELECT key, value FROM onsite_kv ORDER BY key').rows,
  };
}

describe('migrateOnsiteDb', () => {
  it('creates the outbox schema at version 1', () => {
    const db = freshDb();

    migrateOnsiteDb(db, 1);

    expect(versionOf(db)).toBe(1);
    expect(columnsOf(db, 'outbox_entries')).toEqual([
      'report_id',
      'owner_id',
      'stage',
      'captured_at',
      'report_date',
      'entry_json',
      'updated_at',
    ]);
    expect(columnsOf(db, 'outbox_files')).toEqual([
      'media_id',
      'report_id',
      'rel_path',
      'mime',
      'size_bytes',
      'created_at',
    ]);
    expect(columnsOf(db, 'onsite_kv')).toEqual(['key', 'value']);
    const indexes = db
      .execute(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'",
      )
      .rows.map(row => row.name);
    expect(indexes).toEqual(
      expect.arrayContaining([
        'outbox_entries_owner_stage_idx',
        'outbox_files_report_idx',
      ]),
    );
  });

  it('every owner is required and each report is kept once', () => {
    const db = freshDb();
    migrateOnsiteDb(db);
    insertEntry(db, 'r1', SyncStage.PENDING);

    expect(() => insertEntry(db, 'r1', SyncStage.PENDING)).toThrow(/UNIQUE/);
    expect(() =>
      db.execute(
        `INSERT INTO outbox_entries (${ENTRY_COLUMNS}) VALUES (?, NULL, ?, ?, ?, ?, ?)`,
        ['r2', SyncStage.PENDING, 'x', 'x', '{}', 'x'],
      ),
    ).toThrow(/NOT NULL/);
  });

  it('accepts exactly the stages the shared outbox knows', () => {
    // A stage added in web/ without a migration here would make every write of
    // it fail: this test is the reminder.
    const db = freshDb();
    migrateOnsiteDb(db);

    Object.values(SyncStage).forEach(stage =>
      insertEntry(db, `r-${stage}`, stage),
    );
    expect(() => insertEntry(db, 'r-x', 'archivado')).toThrow(/CHECK/);
  });

  it('a file of zero bytes cannot be recorded', () => {
    const db = freshDb();
    migrateOnsiteDb(db);

    expect(() =>
      db.execute(
        'INSERT INTO outbox_files (media_id, report_id, rel_path, mime, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ['m1', 'r1', 'onsite/media/m1.m4a', 'audio/mp4', 0, 'x'],
      ),
    ).toThrow(/CHECK/);
  });

  it('no migration deletes an entry that is not sent', () => {
    // From every version a phone may be at, with its data, to the latest.
    const latest = latestVersion();
    for (let from = 1; from <= latest; from += 1) {
      const db = freshDb();
      migrateOnsiteDb(db, from);
      expect(versionOf(db)).toBe(from);
      seed(db);
      const before = v1Rows(db);

      migrateOnsiteDb(db);

      expect(versionOf(db)).toBe(latest);
      expect(v1Rows(db)).toEqual(before);
    }
  });

  it('no migration runs a statement that could remove or overwrite data', () => {
    const { db, statements } = recording(freshDb());

    migrateOnsiteDb(db);

    expect(statements.length).toBeGreaterThan(0);
    expect(statements.filter(isDestructive)).toEqual([]);
  });

  it('the destructive-statement rule catches what it should', () => {
    for (const bad of [
      'DROP TABLE outbox_entries',
      'drop index outbox_entries_owner_stage_idx',
      'DELETE FROM outbox_entries',
      'delete from outbox_files where 1',
      'ALTER TABLE outbox_entries DROP COLUMN entry_json',
      'ALTER TABLE outbox_entries RENAME TO old_entries',
      'ALTER TABLE outbox_entries RENAME COLUMN stage TO estado',
      "UPDATE outbox_entries SET stage = 'enviado'",
      'UPDATE outbox_entries SET entry_json = NULL',
      "INSERT OR REPLACE INTO outbox_entries VALUES ('x')",
      "REPLACE INTO onsite_kv VALUES ('a', 'b')",
      'VACUUM',
      "CREATE TRIGGER no_borrar BEFORE DELETE ON outbox_entries BEGIN SELECT RAISE(ABORT, 'no'); END",
      "CREATE TRIGGER t AFTER INSERT ON outbox_entries BEGIN UPDATE outbox_entries SET stage = 'enviado'; END",
      'CREATE TABLE outbox_copy AS SELECT * FROM outbox_entries',
      'CREATE TEMP TABLE x AS SELECT 1',
      "DELETE FROM outbox_entries WHERE stage = 'enviado'",
      'DELETE FROM outbox_files',
      'UPDATE outbox_files SET size_bytes = 1',
      "UPDATE OR REPLACE onsite_kv SET value = 'x'",
      "INSERT INTO outbox_entries VALUES (1) ON CONFLICT DO UPDATE SET stage = 'x'",
    ]) {
      expect([bad, isDestructive(bad)]).toEqual([bad, true]);
    }
    for (const good of [
      'CREATE TABLE IF NOT EXISTS outbox_extra (id TEXT PRIMARY KEY)',
      'ALTER TABLE outbox_entries ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
      'CREATE INDEX IF NOT EXISTS outbox_entries_date_idx ON outbox_entries (report_date)',
      'PRAGMA user_version = 2',
    ]) {
      expect([good, isDestructive(good)]).toEqual([good, false]);
    }
  });

  it('migrating twice changes nothing', () => {
    const db = freshDb();
    migrateOnsiteDb(db);
    seed(db);
    const schema = schemaOf(db);
    const rows = v1Rows(db);
    const watched = recording(db);

    migrateOnsiteDb(watched.db);

    expect(schemaOf(db)).toEqual(schema);
    expect(v1Rows(db)).toEqual(rows);
    // Up to date: it only reads the version.
    expect(watched.statements).toEqual(['PRAGMA user_version']);
  });

  it('a migration cut half-way leaves the version before it, and runs whole the next time', () => {
    // A phone killed in the middle of a migration: SQLite rolls the open
    // transaction back. Here every statement of it is the one that fails once.
    const statements = (() => {
      const watched = recording(freshDb());
      migrateOnsiteDb(watched.db);
      return watched.statements;
    })();
    /** The version a database is left at when the statement at `failAt` (1-based) fails: the last bump sent before it. */
    const versionBefore = (failAt: number): number =>
      statements
        .slice(0, failAt - 1)
        .map(sql => /^PRAGMA user_version = (\d+)$/.exec(sql)?.[1])
        .filter((bump): bump is string => bump !== undefined)
        .map(Number)
        .reduce((last, bump) => Math.max(last, bump), 0);
    /** The schema of a database migrated whole up to `version`. */
    const schemaAt = (version: number): string[] => {
      const db = freshDb();
      if (version > 0) migrateOnsiteDb(db, version);
      return schemaOf(db);
    };

    // The last statement of each migration is its version bump: failing exactly there is covered too.
    for (let failAt = 1; failAt <= statements.length; failAt += 1) {
      const db = freshDb();
      let sent = 0;
      const dying: SqlDb = {
        execute: (sql, params) => {
          sent += 1;
          if (sent === failAt) throw new Error('el teléfono se apagó');
          return db.execute(sql, params);
        },
        transaction: work => db.transaction(work),
      };

      expect(() => migrateOnsiteDb(dying)).toThrow('el teléfono se apagó');
      const left = versionBefore(failAt);
      expect(versionOf(db)).toBe(left);
      expect(schemaOf(db)).toEqual(schemaAt(left));

      migrateOnsiteDb(db);
      expect(versionOf(db)).toBe(latestVersion());
    }
  });

  it('leaves alone a database written by a newer version of the app', () => {
    const db = freshDb();
    migrateOnsiteDb(db);
    seed(db);
    db.execute('PRAGMA user_version = 99');
    const watched = recording(db);

    migrateOnsiteDb(watched.db);

    expect(versionOf(db)).toBe(99);
    expect(watched.statements).toEqual(['PRAGMA user_version']);
  });
});

/** Anything that can remove or overwrite what a phone has queued. */
function isDestructive(sql: string): boolean {
  return [
    /\bdrop\b/i,
    /\bdelete\b/i,
    /\btruncate\b/i,
    /\balter\s+table\b[^;]*\b(drop|rename)\b/i,
    /\breplace\b/i,
    /\bupdate\b/i,
    /\bcreate\s+(temp(orary)?\s+)?trigger\b/i,
    /\braise\s*\(/i,
    /\bcreate\s+(temp(orary)?\s+)?table\b[^;]*\bas\s+select\b/i,
    /\binsert\s+or\s+replace\b/i,
    /^\s*replace\s+into\b/i,
    /\bvacuum\b/i,
  ].some(pattern => pattern.test(sql));
}

const mockLogError = jest.fn();
jest.mock('~/core/logger', () => ({
  logger: { error: (...args: unknown[]) => mockLogError(...args) },
}));

// ─── Opening the file on the phone ──────────────────────────────────────────

const mockOpened: FakeOpSqliteHandle[] = [];
const mockOpen = jest.fn();
jest.mock('@op-engineering/op-sqlite', () => ({
  open: (options: { name: string }) => mockOpen(options),
}));

function loadDbModule(): typeof import('../../../src/onsite/outbox/db') {
  let loaded!: typeof import('../../../src/onsite/outbox/db');
  jest.isolateModules(() => {
    loaded = require('../../../src/onsite/outbox/db');
  });
  return loaded;
}

describe('openOnsiteDb', () => {
  let dir: string;
  beforeEach(() => {
    dir = tempDir();
    mockOpened.length = 0;
    mockOpen.mockReset();
    mockOpen.mockImplementation((options: { name: string }) => {
      const handle = nodeOpSqliteHandle(path.join(dir, options.name));
      mockOpened.push(handle);
      return handle;
    });
  });
  afterEach(() => {
    mockOpened.forEach(handle => {
      if (!handle.closed) handle.close();
    });
  });

  it('opens nothing until it is asked: loading the module touches no file', () => {
    loadDbModule();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("opens Klima's own file, never the attendance one, migrated, in WAL with full sync", () => {
    const db = loadDbModule().openOnsiteDb();

    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockOpen).toHaveBeenCalledWith({ name: 'onsite.db' });
    expect(mockOpen.mock.calls.flat()).not.toContainEqual(
      expect.objectContaining({ name: 'zentrack.db' }),
    );
    expect(versionOf(db)).toBe(latestVersion());
    expect(db.execute('PRAGMA journal_mode').rows[0]?.journal_mode).toBe('wal');
    expect(db.execute('PRAGMA synchronous').rows[0]?.synchronous).toBe(2);
  });

  it('keeps going, and logs it, when the file cannot be put in WAL', () => {
    const module = loadDbModule();
    mockLogError.mockClear();
    mockOpen.mockImplementationOnce((options: { name: string }) => {
      const handle = nodeOpSqliteHandle(path.join(dir, options.name));
      mockOpened.push(handle);
      const real = handle.executeSync;
      handle.executeSync = (sql, params) =>
        sql.startsWith('PRAGMA journal_mode')
          ? { rows: [{ journal_mode: 'delete' }] }
          : real(sql, params);
      return handle;
    });

    const db = module.openOnsiteDb();

    expect(versionOf(db)).toBe(latestVersion());
    expect(mockLogError).toHaveBeenCalledTimes(1);
  });

  it('waits for a lock before it asks for WAL: busy_timeout is set first', () => {
    const module = loadDbModule();
    const sent: string[] = [];
    mockOpen.mockImplementationOnce((options: { name: string }) => {
      const handle = nodeOpSqliteHandle(path.join(dir, options.name));
      mockOpened.push(handle);
      const real = handle.executeSync;
      handle.executeSync = (sql, params) => {
        sent.push(sql);
        return real(sql, params);
      };
      return handle;
    });

    module.openOnsiteDb();

    const pragmas = sent.filter(sql => sql.startsWith('PRAGMA'));
    expect(pragmas.slice(0, 3)).toEqual([
      'PRAGMA busy_timeout = 5000',
      'PRAGMA journal_mode = WAL',
      'PRAGMA synchronous = FULL',
    ]);
  });

  it('does not log when the file is in WAL', () => {
    mockLogError.mockClear();
    loadDbModule().openOnsiteDb();
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it('one connection per runtime: opening again gives the same one', () => {
    const module = loadDbModule();
    expect(module.openOnsiteDb()).toBe(module.openOnsiteDb());
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it('a failure while opening closes the handle, and the next open runs everything again', () => {
    const module = loadDbModule();
    mockOpen.mockImplementationOnce((options: { name: string }) => {
      const handle = nodeOpSqliteHandle(path.join(dir, options.name));
      mockOpened.push(handle);
      const real = handle.executeSync;
      handle.executeSync = (sql, params) => {
        if (sql.startsWith('CREATE TABLE IF NOT EXISTS outbox_files')) {
          throw new Error('disco lleno');
        }
        return real(sql, params);
      };
      return handle;
    });

    expect(() => module.openOnsiteDb()).toThrow('disco lleno');
    expect(mockOpened[0]?.closed).toBe(true);

    const db = module.openOnsiteDb();
    expect(mockOpen).toHaveBeenCalledTimes(2);
    expect(versionOf(db)).toBe(latestVersion());
  });
});
