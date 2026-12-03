/**
 * @jest-environment node
 */
import path from 'path';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createPhotoDayStore } from '../../../src/onsite/photo-day/photo-day-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

const ANSWER = {
  today: '2026-12-03',
  projectId: 'obra',
  points: [{ id: 'p1', name: 'Entrada', hint: null, covered: false, referenceKey: 'ref-p1' }],
};

function freshDb(): SqlDb {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return db;
}

describe('the copy of «Foto del día» on the phone', () => {
  it('is each person’s own: another person’s is never read', () => {
    const store = createPhotoDayStore(freshDb());
    store.forOwner('ana').saveCopy(ANSWER);

    expect(store.forOwner('ana').copy()).toEqual(ANSWER);
    expect(store.forOwner('beto').copy()).toBeNull();
  });

  it('a copy that cannot be read is none', () => {
    const db = freshDb();
    const store = createPhotoDayStore(db);
    for (const value of ['no es json', JSON.stringify({ today: 5 }), JSON.stringify({ ...ANSWER, points: 'x' })]) {
      db.execute(
        `INSERT INTO onsite_kv (key, value) VALUES ('photo_day_copy:ana', ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [value],
      );
      expect(store.forOwner('ana').copy()).toBeNull();
    }
  });

  it('forgets everyone’s but the one kept, and everyone’s when nobody is; nothing else of the phone', () => {
    const db = freshDb();
    const store = createPhotoDayStore(db);
    db.execute("INSERT INTO onsite_kv (key, value) VALUES ('other', 'x')");
    store.forOwner('ana').saveCopy(ANSWER);
    store.forOwner('beto').saveCopy(ANSWER);

    store.forgetAllBut('ana');
    expect(store.forOwner('ana').copy()).toEqual(ANSWER);
    expect(store.forOwner('beto').copy()).toBeNull();

    store.forgetAllBut(null);
    expect(store.forOwner('ana').copy()).toBeNull();
    expect(db.execute("SELECT value FROM onsite_kv WHERE key = 'other'").rows).toHaveLength(1);
  });
});
