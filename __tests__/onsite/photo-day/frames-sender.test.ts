/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
import { PhotoRefusal } from '~/features/fotograma/rules';
import { PhotoFraming } from '~/features/fotograma/types';
import { sendQueuedFrames } from '../../../src/onsite/photo-day/frames-sender';
import type {
  FramesOwnerQueue,
  QueuedFrame,
} from '../../../src/onsite/photo-day/frames-queue';
import type { FrameGateway } from '../../../src/onsite/photo-day/photo-gateway';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function frame(id: string): QueuedFrame {
  return {
    id,
    ownerId: 'ana',
    projectId: 'obra',
    pointId: 'p1',
    framing: PhotoFraming.SAME,
    capturedAt: '2026-12-03T12:00:00.000Z',
    capturedOn: '2026-12-03',
    relPath: `onsite/media/${id}.jpg`,
    mime: 'image/jpeg',
    size: 10,
    useAsReference: false,
    refusal: null,
  };
}

/** A failure as the client gives it: the code, and the reason the server put in its payload. */
function failure(code: ErrorCode, reason?: string): AppError {
  return new AppError(code, undefined, {
    context: {
      method: 'POST',
      url: '/x',
      httpStatus: 400,
      payload: reason ? { reason } : undefined,
    },
  });
}

function setup(ids: string[], failures: Record<string, AppError> = {}) {
  let waiting = ids.map(frame);
  const refused = new Map<string, PhotoRefusal>();
  const queue: FramesOwnerQueue = {
    enqueue: jest.fn(),
    pending: jest.fn(() => waiting),
    refused: jest.fn(() => []),
    markRefused: jest.fn((id, reason) => {
      refused.set(id, reason);
      waiting = waiting.filter(item => item.id !== id);
    }),
    remove: jest.fn(id => {
      waiting = waiting.filter(item => item.id !== id);
    }),
    pointsQueuedOn: jest.fn(() => []),
  };
  const removed: string[] = [];
  const files = {
    uriOf: (relPath: string) => `file:///docs/${relPath}`,
    remove: jest.fn(async (relPath: string) => {
      removed.push(relPath);
    }),
  };
  const sent: string[] = [];
  const gateway: FrameGateway = {
    uploadFrame: jest.fn(async item => {
      const error = failures[item.id];
      if (error) throw error;
      sent.push(item.id);
    }),
  };
  return { queue, files, gateway, sent, removed, refused, waiting: () => waiting };
}

describe('sending the waiting frames', () => {
  it('sends them oldest first and lets each one go, file included, once the server has it', async () => {
    const s = setup(['a', 'b']);

    const result = await sendQueuedFrames(s);

    expect(result).toEqual({ sent: 2, refused: 0, stoppedBy: null });
    expect(s.sent).toEqual(['a', 'b']);
    expect(s.removed).toEqual(['onsite/media/a.jpg', 'onsite/media/b.jpg']);
    expect(s.waiting()).toEqual([]);
  });

  it('hands the gateway the stored file where the phone has it', async () => {
    const s = setup(['a']);

    await sendQueuedFrames(s);

    expect(s.gateway.uploadFrame).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), {
      uri: 'file:///docs/onsite/media/a.jpg',
      mime: 'image/jpeg',
      size: 10,
    });
  });

  it.each<ErrorCode>(['NETWORK', 'SERVER_ERROR', 'UNAUTHORIZED', 'UNKNOWN'])(
    'a %s stops the pass and keeps everything it did not send, files too',
    async code => {
      const s = setup(['a', 'b', 'c'], { b: failure(code) });

      const result = await sendQueuedFrames(s);

      expect(result).toEqual({ sent: 1, refused: 0, stoppedBy: code });
      expect(s.waiting().map(item => item.id)).toEqual(['b', 'c']);
      expect(s.removed).toEqual(['onsite/media/a.jpg']);
    },
  );

  it('a send that raced with its own retry is answered as already stored, and counts as sent', async () => {
    const s = setup(['a', 'b'], { a: failure('CONFLICT') });

    const result = await sendQueuedFrames(s);

    expect(result).toEqual({ sent: 2, refused: 0, stoppedBy: null });
    expect(s.removed).toEqual(['onsite/media/a.jpg', 'onsite/media/b.jpg']);
    expect(s.refused.size).toBe(0);
  });

  it.each([
    ['BAD_REQUEST', PhotoRefusal.POINT_RETIRED],
    ['BAD_REQUEST', PhotoRefusal.TOO_OLD],
    ['BAD_REQUEST', PhotoRefusal.TIME_FUTURE],
    ['BAD_REQUEST', PhotoRefusal.INVALID_PHOTO],
    ['FORBIDDEN', PhotoRefusal.NOT_ALLOWED],
    ['NOT_FOUND', PhotoRefusal.NOT_FOUND],
  ] as const)(
    'a %s with the reason «%s» is refused for good: the photo stays, marked, and the rest still go',
    async (code, reason) => {
      const s = setup(['a', 'b'], { a: failure(code, reason) });

      const result = await sendQueuedFrames(s);

      expect(result).toEqual({ sent: 1, refused: 1, stoppedBy: null });
      expect(s.refused.get('a')).toBe(reason);
      // Never thrown away without telling the person: its file is still on the phone.
      expect(s.removed).toEqual(['onsite/media/b.jpg']);
      expect(s.queue.remove).not.toHaveBeenCalledWith('a');
    },
  );

  it('with no reason from the server, the code says what it means', async () => {
    const s = setup(['a', 'b', 'c'], {
      a: failure('FORBIDDEN'),
      b: failure('NOT_FOUND'),
      c: failure('BAD_REQUEST'),
    });

    await sendQueuedFrames(s);

    expect([...s.refused.entries()]).toEqual([
      ['a', PhotoRefusal.NOT_ALLOWED],
      ['b', PhotoRefusal.NOT_FOUND],
      ['c', PhotoRefusal.INVALID_PHOTO],
    ]);
  });

  it('a reason this app does not know is read by its code, never trusted', async () => {
    const s = setup(['a'], { a: failure('BAD_REQUEST', 'algo-nuevo') });

    await sendQueuedFrames(s);

    expect(s.refused.get('a')).toBe(PhotoRefusal.INVALID_PHOTO);
  });

  it('never throws, whatever the queue does', async () => {
    const s = setup(['a']);
    (s.queue.pending as jest.Mock).mockImplementation(() => {
      throw new Error('disk');
    });

    await expect(sendQueuedFrames(s)).resolves.toMatchObject({ stoppedBy: 'UNKNOWN' });
  });
});
