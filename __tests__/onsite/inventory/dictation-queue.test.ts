/**
 * @jest-environment node
 */
import path from 'path';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createDictationQueue } from '../../../src/onsite/inventory/dictation-queue';
import type { QueuedDictation } from '../../../src/onsite/inventory/dictation-queue';
import { DictationRefusal } from '../../../src/onsite/inventory/dictation-verdict';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function freshDb(): SqlDb {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return db;
}

function dictation(id: string, ownerId: string, changes: Partial<QueuedDictation> = {}): Omit<QueuedDictation, 'refusal'> {
  return {
    id,
    ownerId,
    spokenAt: '2026-12-03T12:00:00.000Z',
    relPath: `onsite/media/${id}.m4a`,
    mime: 'audio/mp4',
    size: 1234,
    ...changes,
  };
}

describe('the dictations waiting on the phone', () => {
  it('are each person’s own: another person never reads, sends or removes them', () => {
    const queue = createDictationQueue(freshDb());
    queue.forOwner('ana').enqueue(dictation('d1', 'ana'));
    queue.forOwner('beto').enqueue(dictation('d2', 'beto'));

    expect(queue.forOwner('ana').pending(10).map(item => item.id)).toEqual(['d1']);
    expect(queue.forOwner('beto').pendingCount()).toBe(1);

    queue.forOwner('beto').remove('d1');
    expect(queue.forOwner('ana').pending(10)).toHaveLength(1);
    expect(queue.forOwner('nadie').pending(10)).toEqual([]);
    expect(queue.forOwner('nadie').pendingCount()).toBe(0);
  });

  it('refuses to keep a recording for a person it is not of', () => {
    const queue = createDictationQueue(freshDb());

    expect(() => queue.forOwner('ana').enqueue(dictation('d1', 'beto'))).toThrow();
    expect(queue.forOwner('beto').pending(10)).toEqual([]);
  });

  it('keeps one per id: the same recording queued twice is one', () => {
    const queue = createDictationQueue(freshDb());
    queue.forOwner('ana').enqueue(dictation('d1', 'ana'));
    queue.forOwner('ana').enqueue(dictation('d1', 'ana', { size: 99 }));

    expect(queue.forOwner('ana').pending(10)).toEqual([expect.objectContaining({ id: 'd1', size: 1234, refusal: null })]);
  });

  it('are sent oldest first, and only as many as asked for', () => {
    const queue = createDictationQueue(freshDb());
    const mine = queue.forOwner('ana');
    mine.enqueue(dictation('late', 'ana', { spokenAt: '2026-12-03T15:00:00.000Z' }));
    mine.enqueue(dictation('early', 'ana', { spokenAt: '2026-12-03T09:00:00.000Z' }));

    expect(mine.pending(1).map(item => item.id)).toEqual(['early']);
    expect(mine.pending(10).map(item => item.id)).toEqual(['early', 'late']);
  });

  it('a refused one is no longer sent, stays with its reason, and counts as nothing waiting', () => {
    const queue = createDictationQueue(freshDb());
    const mine = queue.forOwner('ana');
    mine.enqueue(dictation('d1', 'ana'));

    mine.markRefused('d1', DictationRefusal.NOT_ALLOWED);

    expect(mine.pending(10)).toEqual([]);
    expect(mine.pendingCount()).toBe(0);
    expect(mine.refused()).toEqual([expect.objectContaining({ id: 'd1', refusal: DictationRefusal.NOT_ALLOWED })]);
    expect(queue.forOwner('beto').refused()).toEqual([]);
  });

  it('a person cannot mark or remove another person’s', () => {
    const queue = createDictationQueue(freshDb());
    queue.forOwner('ana').enqueue(dictation('d1', 'ana'));

    queue.forOwner('beto').markRefused('d1', DictationRefusal.INVALID_AUDIO);
    queue.forOwner('beto').remove('d1');

    expect(queue.forOwner('ana').pending(10)).toHaveLength(1);
  });

  it('what the phone’s account kept before it knew its person is adopted once, and is hers', () => {
    const queue = createDictationQueue(freshDb());
    queue.forOwner('cuenta-1').enqueue(dictation('d1', 'cuenta-1'));

    expect(queue.adoptOwner('cuenta-1', 'persona')).toBe(1);
    expect(queue.adoptOwner('cuenta-1', 'persona')).toBe(0);
    expect(queue.adoptOwner('persona', 'persona')).toBe(0);
    expect(queue.forOwner('persona').pending(10).map(item => item.id)).toEqual(['d1']);
    expect(queue.forOwner('cuenta-1').pending(10)).toEqual([]);
  });
});
