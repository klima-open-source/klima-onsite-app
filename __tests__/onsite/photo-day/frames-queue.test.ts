/**
 * @jest-environment node
 */
import path from 'path';
import { PhotoRefusal } from '~/features/fotograma/rules';
import { PhotoFraming } from '~/features/fotograma/types';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createFramesQueue } from '../../../src/onsite/photo-day/frames-queue';
import type { QueuedFrame } from '../../../src/onsite/photo-day/frames-queue';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function freshDb(): SqlDb {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return db;
}

function frame(id: string, ownerId: string, changes: Partial<QueuedFrame> = {}): QueuedFrame {
  return {
    useAsReference: false,
    refusal: null,
    id,
    ownerId,
    projectId: 'obra',
    pointId: 'p1',
    framing: PhotoFraming.SAME,
    capturedAt: '2026-12-03T12:00:00.000Z',
    capturedOn: '2026-12-03',
    relPath: `onsite/media/${id}.jpg`,
    mime: 'image/jpeg',
    size: 1234,
    ...changes,
  };
}

describe('the frames waiting on the phone', () => {
  it('are each person’s own: another person never reads, sends or removes them', () => {
    const queue = createFramesQueue(freshDb());
    queue.forOwner('ana').enqueue(frame('f1', 'ana'));
    queue.forOwner('beto').enqueue(frame('f2', 'beto'));

    expect(queue.forOwner('ana').pending(10).map(item => item.id)).toEqual(['f1']);
    expect(queue.forOwner('beto').pending(10).map(item => item.id)).toEqual(['f2']);

    queue.forOwner('beto').remove('f1');
    expect(queue.forOwner('ana').pending(10)).toHaveLength(1);
    expect(queue.forOwner('nadie').pending(10)).toEqual([]);
  });

  it('never keeps a frame under the name of a person it was not taken for', () => {
    const queue = createFramesQueue(freshDb());

    expect(() => queue.forOwner('ana').enqueue(frame('f1', 'beto'))).toThrow();
    expect(queue.forOwner('beto').pending(10)).toEqual([]);
  });

  it('go out oldest first, and the same frame twice is one', () => {
    const queue = createFramesQueue(freshDb()).forOwner('ana');
    queue.enqueue(frame('b', 'ana', { capturedAt: '2026-12-03T13:00:00.000Z' }));
    queue.enqueue(frame('a', 'ana', { capturedAt: '2026-12-03T12:00:00.000Z' }));
    queue.enqueue(frame('a', 'ana'));

    expect(queue.pending(10).map(item => item.id)).toEqual(['a', 'b']);
    expect(queue.pending(1)).toHaveLength(1);
  });

  it('say which points the person already took a frame for today', () => {
    const queue = createFramesQueue(freshDb()).forOwner('ana');
    queue.enqueue(frame('a', 'ana', { pointId: 'p1' }));
    queue.enqueue(frame('b', 'ana', { pointId: 'p1' }));
    queue.enqueue(frame('c', 'ana', { pointId: 'p2', capturedOn: '2026-12-02' }));

    expect(queue.pointsQueuedOn('2026-12-03')).toEqual(['p1']);
    expect(queue.pointsQueuedOn('2026-12-02')).toEqual(['p2']);
  });

  it('keep no position: the table has no column for one', () => {
    const db = freshDb();
    const columns = db
      .execute("SELECT name FROM pragma_table_info('photo_frame_queue')")
      .rows.map(row => String(row.name));

    expect(columns.sort()).toEqual(
      [
        'captured_at',
        'captured_on',
        'framing',
        'id',
        'mime',
        'owner_id',
        'point_id',
        'project_id',
        'refused_reason',
        'rel_path',
        'size_bytes',
        'use_as_reference',
      ].sort(),
    );
  });

  it('a row that is not a frame is set aside, never handed out and never deleted', () => {
    const db = freshDb();
    const queue = createFramesQueue(db).forOwner('ana');
    queue.enqueue(frame('a', 'ana'));
    // The CHECK refuses a framing that is none: a frame is never stored with one.
    expect(() =>
      db.execute(
        `INSERT INTO photo_frame_queue (id, owner_id, project_id, point_id, framing, captured_at, captured_on, rel_path, mime, size_bytes)
         VALUES ('x', 'ana', 'o', 'p', 'raro', 't', 'd', 'r', 'm', 1)`,
      ),
    ).toThrow();
    expect(queue.pending(10).map(item => item.id)).toEqual(['a']);
  });

  it('keeps a frame the server refused, with its reason and its file, and stops sending it', () => {
    const queue = createFramesQueue(freshDb()).forOwner('ana');
    queue.enqueue(frame('a', 'ana'));
    queue.enqueue(frame('b', 'ana', { capturedAt: '2026-12-03T13:00:00.000Z' }));

    queue.markRefused('a', PhotoRefusal.POINT_RETIRED);

    expect(queue.pending(10).map(item => item.id)).toEqual(['b']);
    expect(queue.refused()).toEqual([
      expect.objectContaining({
        id: 'a',
        refusal: PhotoRefusal.POINT_RETIRED,
        relPath: 'onsite/media/a.jpg',
      }),
    ]);
    // It is no longer a photo taken for today that waits to be sent.
    expect(queue.pointsQueuedOn('2026-12-03')).toEqual(['p1']);
    queue.remove('b');
    expect(queue.pointsQueuedOn('2026-12-03')).toEqual([]);
  });

  it('never marks or lists another person’s frame as refused', () => {
    const queue = createFramesQueue(freshDb());
    queue.forOwner('ana').enqueue(frame('a', 'ana'));

    queue.forOwner('beto').markRefused('a', PhotoRefusal.TOO_OLD);

    expect(queue.forOwner('ana').refused()).toEqual([]);
    expect(queue.forOwner('beto').refused()).toEqual([]);
    expect(queue.forOwner('ana').pending(10)).toHaveLength(1);
  });

  it('remembers that the resident asked for a frame to become the reference', () => {
    const queue = createFramesQueue(freshDb()).forOwner('ana');
    queue.enqueue(frame('a', 'ana', { useAsReference: true }));
    queue.enqueue(frame('b', 'ana'));

    expect(queue.pending(10).map(item => item.useAsReference)).toEqual([true, false]);
  });
});
