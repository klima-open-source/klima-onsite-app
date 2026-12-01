/**
 * A phone for the outbox tests: `onsite.db` on a real SQLite file, the
 * outbox's folder on a real disk (a temporary one), and the store over both.
 * `restart()` is the app killed and opened again: a new connection on the same
 * file, which sees exactly what was committed.
 */
import fs from 'fs';
import path from 'path';
import { migrateOnsiteDb } from '../src/onsite/outbox/db';
import { createOnsiteFiles } from '../src/onsite/outbox/files';
import type { FileSystem } from '../src/onsite/outbox/files';
import { createSqliteOutboxStore } from '../src/onsite/outbox/sqlite-store';
import type {
  OnsiteFiles,
  OutboxOwnerView,
  SqliteOutboxStore,
} from '../src/onsite/outbox/sqlite-store';
import { OWNER } from './outbox-rules';
import type { RunStatement, SqlDb } from '../src/onsite/outbox/sql';
import { sqlDbOver } from '../src/onsite/outbox/sql';
import { nodeFileSystem, writeTemp } from './node-files';
import { nodeRunner, openNodeSqlite, tempDir } from './node-sqlite';
import type { NodeSqlite } from './node-sqlite';

export interface Phone {
  /** The app's documents folder in this launch. */
  docs: string;
  dbFile: string;
  connection: NodeSqlite;
  db: SqlDb;
  files: OnsiteFiles;
  /** What the phone-level screen sees: counts only. */
  unbound: SqliteOutboxStore;
  /** The port, for the person the tests are about (`OWNER`). */
  store: OutboxOwnerView;
  /** The port, for anyone else on the phone. */
  as(ownerId: string): OutboxOwnerView;
  /** What the recorder or the camera leaves: a file in the temporary folder. */
  tmpFile(name: string, content: string): string;
  /** What the recorder leaves, in the place the app asks captures to go: `Documents/onsite/tmp/<mediaId>`. */
  captureFile(mediaId: string, content: string): string;
  /** The app is killed and opened again. */
  restart(options?: PhoneOptions): Phone;
}

export interface PhoneOptions {
  /** Wraps the statement runner, to kill the app at a chosen statement. */
  run?: (inner: RunStatement) => RunStatement;
  /** Wraps the file system, to kill the app at a chosen file operation. */
  fs?: FileSystem;
  /** Where the documents folder is in this launch (iOS moves it on update). */
  docs?: string;
}

function launch(dir: string, dbFile: string, options: PhoneOptions): Phone {
  const docs = options.docs ?? path.join(dir, 'Documents');
  fs.mkdirSync(docs, { recursive: true });
  const connection = openNodeSqlite(dbFile);
  const run = nodeRunner(connection.raw);
  const db = options.run ? sqlDbOver(options.run(run)) : connection.db;
  migrateOnsiteDb(connection.db);
  const files = createOnsiteFiles(options.fs ?? nodeFileSystem, () => docs);
  const unbound = createSqliteOutboxStore(db, files);
  return {
    docs,
    dbFile,
    connection,
    db,
    files,
    unbound,
    store: unbound.forOwner(OWNER),
    as: ownerId => unbound.forOwner(ownerId),
    tmpFile: (name, content) => writeTemp(path.join(dir, 'tmp'), name, content),
    captureFile: (mediaId, content) => {
      const target = files.tmpPathFor(mediaId);
      return writeTemp(path.dirname(target), path.basename(target), content);
    },
    restart(next = {}) {
      try {
        connection.close();
      } catch {
        // Already closed.
      }
      return launch(dir, dbFile, { docs, ...next });
    },
  };
}

export function newPhone(options: PhoneOptions = {}): Phone {
  const dir = tempDir();
  return launch(dir, path.join(dir, 'onsite.db'), options);
}

/** The absolute path behind a stored file's `uri`. */
export function pathOf(uri: string): string {
  return uri.replace(/^file:\/\//, '');
}
