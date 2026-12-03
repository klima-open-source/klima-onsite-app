/**
 * @jest-environment node
 */
import path from 'path';
import { MilestoneStatus } from '~/features/schedule/types';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createScheduleStore } from '../../../src/onsite/schedule/schedule-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const COPY = {
  schedule: {
    projectId: 'p1',
    progress: 61.5,
    syncedAt: '2026-12-02T15:00:00.000Z',
    milestones: [
      {
        name: 'Cableado',
        progress: 25,
        expected: 50,
        delta: -25,
        status: MilestoneStatus.BEHIND,
        plannedEnd: null,
        projectedEnd: null,
        delayed: false,
      },
    ],
    activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
    plannedOperationDate: '2027-03-04',
    supplies: [{ name: 'Paneles', text: 'En zona franca' }],
  },
  fetchedAt: '2026-12-03T14:00:00.000Z',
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

describe('the copy of «Cómo va la obra» on the phone', () => {
  it('is each person’s own, with its date: another person’s is never read', () => {
    const store = createScheduleStore(freshDb());
    store.forOwner('persona-ana').saveCopy(COPY);
    expect(store.forOwner('persona-ana').copy()).toEqual(COPY);
    expect(store.forOwner('persona-beto').copy()).toBeNull();
  });

  it('is kept under the owner key she is given, and under nothing else', () => {
    const db = freshDb();
    createScheduleStore(db).forOwner('persona-ana').saveCopy(COPY);
    expect(keys(db)).toEqual(['schedule_copy:persona-ana']);
  });

  it('a copy that cannot be read is none, never a number', () => {
    const db = freshDb();
    const store = createScheduleStore(db);
    for (const value of [
      'no es json',
      '{"schedule":1}',
      JSON.stringify({
        ...COPY,
        schedule: { ...COPY.schedule, progress: 'x' },
      }),
    ]) {
      db.execute(
        `INSERT INTO onsite_kv (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        ['schedule_copy:persona-ana', value],
      );
      expect(store.forOwner('persona-ana').copy()).toBeNull();
    }
  });

  it('forgetAllBut keeps one person’s copy and takes everyone else’s, nothing else of the phone', () => {
    const db = freshDb();
    db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      'on_time_copy:persona-ana',
      'x',
    ]);
    const store = createScheduleStore(db);
    store.forOwner('persona-ana').saveCopy(COPY);
    store.forOwner('persona-beto').saveCopy(COPY);
    store.forgetAllBut('persona-ana');
    expect(keys(db)).toEqual([
      'on_time_copy:persona-ana',
      'schedule_copy:persona-ana',
    ]);
    store.forgetAllBut(null);
    expect(keys(db)).toEqual(['on_time_copy:persona-ana']);
  });
});
