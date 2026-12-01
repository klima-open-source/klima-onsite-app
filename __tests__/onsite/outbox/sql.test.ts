/**
 * @jest-environment node
 */
import path from 'path';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

function table(): SqlDb {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  db.execute('CREATE TABLE t (id TEXT PRIMARY KEY)');
  return db;
}

const ids = (db: SqlDb) =>
  db.execute('SELECT id FROM t ORDER BY id').rows.map(row => row.id);

describe('sqlDbOver: the transaction rules the phone and the tests share', () => {
  it('a throw rolls every write back and is thrown again', () => {
    const db = table();

    expect(() =>
      db.transaction(() => {
        db.execute('INSERT INTO t (id) VALUES (?)', ['a']);
        db.execute('INSERT INTO t (id) VALUES (?)', ['a']); // UNIQUE fails
      }),
    ).toThrow(/UNIQUE/);

    expect(ids(db)).toEqual([]);
  });

  it('refuses work that waits, and keeps none of it', async () => {
    // It would commit before the work finished: half a change on disk.
    const db = table();

    expect(() =>
      db.transaction(async () => {
        db.execute('INSERT INTO t (id) VALUES (?)', ['a']);
      }),
    ).toThrow(/síncrono/);

    expect(ids(db)).toEqual([]);
  });

  it('a transaction inside another joins it: both or neither', () => {
    const db = table();

    expect(() =>
      db.transaction(() => {
        db.transaction(() =>
          db.execute('INSERT INTO t (id) VALUES (?)', ['a']),
        );
        throw new Error('después');
      }),
    ).toThrow('después');
    expect(ids(db)).toEqual([]);

    db.transaction(() => {
      db.transaction(() => db.execute('INSERT INTO t (id) VALUES (?)', ['b']));
    });
    expect(ids(db)).toEqual(['b']);
  });

  it('commits what it returns', () => {
    const db = table();

    const result = db.transaction(() => {
      db.execute('INSERT INTO t (id) VALUES (?)', ['a']);
      return 'listo';
    });

    expect(result).toBe('listo');
    expect(ids(db)).toEqual(['a']);
  });
});
