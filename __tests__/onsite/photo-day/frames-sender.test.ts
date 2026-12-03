/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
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
  };
}

function setup(ids: string[], failures: Record<string, ErrorCode> = {}) {
  let waiting = ids.map(frame);
  const queue: FramesOwnerQueue = {
    enqueue: jest.fn(),
    pending: jest.fn(() => waiting),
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
      const code = failures[item.id];
      if (code) throw new AppError(code);
      sent.push(item.id);
    }),
  };
  return { queue, files, gateway, sent, removed, waiting: () => waiting };
}

describe('sending the waiting frames', () => {
  it('sends them oldest first and lets each one go, file included, once the server has it', async () => {
    const s = setup(['a', 'b']);

    const result = await sendQueuedFrames(s);

    expect(result).toEqual({ sent: 2, dropped: 0, stoppedBy: null });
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
      const s = setup(['a', 'b', 'c'], { b: code });

      const result = await sendQueuedFrames(s);

      expect(result).toEqual({ sent: 1, dropped: 0, stoppedBy: code });
      expect(s.waiting().map(item => item.id)).toEqual(['b', 'c']);
      expect(s.removed).toEqual(['onsite/media/a.jpg']);
    },
  );

  it.each<ErrorCode>(['BAD_REQUEST', 'FORBIDDEN', 'NOT_FOUND'])(
    'a %s is a refusal for good: the frame is let go and the rest still go',
    async code => {
      const s = setup(['a', 'b'], { a: code });

      const result = await sendQueuedFrames(s);

      expect(result).toEqual({ sent: 1, dropped: 1, stoppedBy: null });
      expect(s.sent).toEqual(['b']);
      expect(s.waiting()).toEqual([]);
    },
  );

  it('never throws, whatever the queue does', async () => {
    const s = setup(['a']);
    (s.queue.pending as jest.Mock).mockImplementation(() => {
      throw new Error('disk');
    });

    await expect(sendQueuedFrames(s)).resolves.toMatchObject({ stoppedBy: 'UNKNOWN' });
  });
});
