/**
 * @jest-environment node
 */
import path from 'path';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createOnTimeStore } from '../../../src/onsite/on-time/on-time-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const COPY = {
  count: { month: '2026-12', onTime: 38, expected: 40 },
  fetchedAt: '2026-12-02T15:20:00.000Z',
};

function freshDb(): SqlDb {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return db;
}

function keys(db: SqlDb): string[] {
  return db
    .execute('SELECT key FROM onsite_kv ORDER BY key')
    .rows.map(row => String(row.key));
}

describe('the copy of «Reportes a tiempo» on the phone', () => {
  it('is each person’s own, with its date: another person’s is never read', () => {
    const store = createOnTimeStore(freshDb());
    store.forOwner('ana').saveCopy(COPY);
    expect(store.forOwner('ana').copy()).toEqual(COPY);
    expect(store.forOwner('beto').copy()).toBeNull();
  });

  it('a copy that cannot be read is none, never a number', () => {
    const db = freshDb();
    const store = createOnTimeStore(db);
    for (const value of [
      'no es json',
      JSON.stringify({
        count: { month: '2026-12', onTime: 41, expected: 40 },
        fetchedAt: 'x',
      }),
      JSON.stringify({
        count: { month: '2026-12', onTime: 1 },
        fetchedAt: 'x',
      }),
    ]) {
      db.execute(
        `INSERT INTO onsite_kv (key, value) VALUES ('on_time_copy:ana', ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [value],
      );
      expect(store.forOwner('ana').copy()).toBeNull();
    }
  });

  it('forgets everyone’s but the one kept, and everyone’s when nobody is; nothing else of the phone', () => {
    const db = freshDb();
    db.execute(
      "INSERT INTO onsite_kv (key, value) VALUES ('outbox_lease', 'x')",
    );
    db.execute(
      "INSERT INTO onsite_kv (key, value) VALUES ('requests_copy:beto', 'x')",
    );
    const store = createOnTimeStore(db);
    store.forOwner('ana').saveCopy(COPY);
    store.forOwner('beto').saveCopy(COPY);

    store.forgetAllBut('ana');
    expect(keys(db)).toEqual([
      'on_time_copy:ana',
      'outbox_lease',
      'requests_copy:beto',
    ]);

    store.forgetAllBut(null);
    expect(keys(db)).toEqual(['outbox_lease', 'requests_copy:beto']);
  });
});
