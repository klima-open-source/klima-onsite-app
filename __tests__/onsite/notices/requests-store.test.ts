/**
 * @jest-environment node
 */
import path from 'path';
import { BlockerStatus, VarianceReason } from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createRequestsStore } from '../../../src/onsite/notices/requests-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const ITEM: MyBlocker = {
  id: 'b1',
  description: 'Falta cable de 35 mm',
  category: VarianceReason.MATERIALS,
  status: BlockerStatus.OPEN,
  openedAt: '2026-12-01T12:10:00.000Z',
  closedAt: null,
  closedByName: null,
};
const COPY = { items: [ITEM], fetchedAt: '2026-12-02T15:20:00.000Z' };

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

describe('the copy of «Lo que pediste» on the phone', () => {
  it('is each person’s own: another person’s is never read', () => {
    const store = createRequestsStore(freshDb());
    store.forOwner('ana').saveCopy(COPY);
    expect(store.forOwner('ana').copy()).toEqual(COPY);
    expect(store.forOwner('beto').copy()).toBeNull();
  });

  it('keeps what she has seen, and nothing until she has looked', () => {
    const store = createRequestsStore(freshDb());
    expect(store.forOwner('ana').seen()).toBeNull();
    store.forOwner('ana').saveSeen({ b1: BlockerStatus.CLOSED });
    expect(store.forOwner('ana').seen()).toEqual({ b1: BlockerStatus.CLOSED });
    expect(store.forOwner('beto').seen()).toBeNull();
  });

  it('a copy that cannot be read is no copy', () => {
    const db = freshDb();
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      'requests_copy:ana',
      '{"items":[{"id":1}]',
    ]);
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      'requests_seen:ana',
      '{"b1":"perdido"}',
    ]);
    const store = createRequestsStore(db);
    expect(store.forOwner('ana').copy()).toBeNull();
    expect(store.forOwner('ana').seen()).toBeNull();
  });

  it('another person on the phone: everyone else’s goes, hers stays, nothing else of the phone is touched', () => {
    const db = freshDb();
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      'presence_consent:beto',
      'accepted',
    ]);
    const store = createRequestsStore(db);
    store.forOwner('ana').saveCopy(COPY);
    store.forOwner('ana').saveSeen({ b1: BlockerStatus.OPEN });
    store.forOwner('beto').saveCopy(COPY);
    store.forOwner('beto').saveSeen({ b1: BlockerStatus.OPEN });

    store.forgetAllBut('ana');

    expect(keys(db)).toEqual([
      'presence_consent:beto',
      'requests_copy:ana',
      'requests_seen:ana',
    ]);
  });

  it('signing out: nobody’s copy stays', () => {
    const db = freshDb();
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      'outbox_lease',
      'x',
    ]);
    const store = createRequestsStore(db);
    store.forOwner('ana').saveCopy(COPY);
    store.forOwner('ana').saveSeen({ b1: BlockerStatus.OPEN });

    store.forgetAllBut(null);

    expect(keys(db)).toEqual(['outbox_lease']);
  });
});
