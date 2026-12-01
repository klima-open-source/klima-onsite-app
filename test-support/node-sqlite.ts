/**
 * Real SQLite for the outbox tests, through `node:sqlite` (Node >= 22.13): the
 * same SQL engine as the phone, with no new dependency. Only the statement
 * runner is swapped: transactions, constraints and rollbacks are SQLite's own,
 * and the transaction rules are `sqlDbOver`, the code the phone runs.
 */
import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'os';
import path from 'path';
import { sqlDbOver } from '../src/onsite/outbox/sql';
import type {
  RunStatement,
  SqlDb,
  SqlRow,
  SqlValue,
} from '../src/onsite/outbox/sql';

const created: string[] = [];

/** A fresh folder for one test's files. Removed after each test. */
export function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onsite-outbox-'));
  created.push(dir);
  return dir;
}

afterEach(() => {
  created.splice(0).forEach(dir => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

/**
 * One statement, as op-sqlite's `executeSync` runs it: plain row objects. A
 * string with two statements is refused, because `prepare` would silently run
 * only the first.
 */
export function nodeRunner(raw: DatabaseSync): RunStatement {
  return (sql, params) => {
    if (/;\s*\S/.test(sql)) {
      throw new Error(`One statement per call: ${sql}`);
    }
    return raw
      .prepare(sql)
      .all(...params)
      .map(row => ({ ...row }));
  };
}

export interface NodeSqlite {
  db: SqlDb;
  raw: DatabaseSync;
  /** Like the process dying: whatever was not committed is gone. */
  close(): void;
}

/** A connection to `file`; two calls on the same file are two runtimes on one phone. */
export function openNodeSqlite(file: string): NodeSqlite {
  const raw = new DatabaseSync(file);
  return { db: sqlDbOver(nodeRunner(raw)), raw, close: () => raw.close() };
}

/** What op-sqlite's `open` returns, the part `db.ts` uses, over `node:sqlite`. */
export interface FakeOpSqliteHandle {
  executeSync(sql: string, params?: SqlValue[]): { rows: SqlRow[] };
  close(): void;
  closed: boolean;
}

export function nodeOpSqliteHandle(file: string): FakeOpSqliteHandle {
  const raw = new DatabaseSync(file);
  const run = nodeRunner(raw);
  const handle: FakeOpSqliteHandle = {
    closed: false,
    executeSync: (sql, params = []) => ({ rows: run(sql, params) }),
    close: () => {
      raw.close();
      handle.closed = true;
    },
  };
  return handle;
}
