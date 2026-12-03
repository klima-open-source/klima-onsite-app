/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import type { ErrorCode } from '~/core/errors';
import type {
  DictationsOwnerQueue,
  QueuedDictation,
} from '../../../src/onsite/inventory/dictation-queue';
import type { DictationGateway } from '../../../src/onsite/inventory/dictation-gateway';
import { sendQueuedDictations, DICTATIONS_PER_PASS } from '../../../src/onsite/inventory/dictation-sender';
import { DictationRefusal } from '../../../src/onsite/inventory/dictation-verdict';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function dictation(id: string): QueuedDictation {
  return {
    id,
    ownerId: 'ana',
    spokenAt: '2026-12-03T12:00:00.000Z',
    relPath: `onsite/media/${id}.m4a`,
    mime: 'audio/mp4',
    size: 10,
    refusal: null,
  };
}

function setup(ids: string[], failures: Record<string, AppError> = {}) {
  let waiting = ids.map(dictation);
  const refused = new Map<string, DictationRefusal>();
  const queue: DictationsOwnerQueue = {
    enqueue: jest.fn(),
    pending: jest.fn((limit: number) => waiting.slice(0, limit)),
    pendingCount: jest.fn(() => waiting.length),
    refused: jest.fn(() => []),
    markRefused: jest.fn((id, reason) => {
      refused.set(id, reason);
      waiting = waiting.filter(item => item.id !== id);
    }),
    remove: jest.fn(id => {
      waiting = waiting.filter(item => item.id !== id);
    }),
  };
  const removed: string[] = [];
  const files = {
    uriOf: (relPath: string) => `file:///docs/${relPath}`,
    remove: jest.fn(async (relPath: string) => {
      removed.push(relPath);
    }),
  };
  const sent: string[] = [];
  const gateway: DictationGateway = {
    uploadDictation: jest.fn(async item => {
      const error = failures[item.id];
      if (error) throw error;
      sent.push(item.id);
    }),
  };
  return { queue, files, gateway, sent, removed, refused, waiting: () => waiting };
}

const failure = (code: ErrorCode) => new AppError(code);

describe('sending the waiting dictations', () => {
  it('sends the oldest first; each leaves the queue and its file the phone once the server has read it', async () => {
    const app = setup(['d1', 'd2']);

    const result = await sendQueuedDictations(app);

    expect(app.sent).toEqual(['d1', 'd2']);
    expect(app.removed).toEqual(['onsite/media/d1.m4a', 'onsite/media/d2.m4a']);
    expect(result).toEqual({ sent: 2, refused: 0, stoppedBy: null });
    expect(app.gateway.uploadDictation).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), {
      uri: 'file:///docs/onsite/media/d1.m4a',
      mime: 'audio/mp4',
      size: 10,
    });
  });

  it('takes only a few per pass: the lease is held while it works', async () => {
    const app = setup(['a', 'b', 'c', 'd', 'e']);

    await sendQueuedDictations(app);

    expect(app.sent).toHaveLength(DICTATIONS_PER_PASS);
    expect(app.waiting()).toHaveLength(2);
  });

  it.each(['NETWORK', 'SERVER_ERROR', 'UNAUTHORIZED', 'UNKNOWN'] as ErrorCode[])(
    'a %s stops the pass and keeps everything, the recording and its file',
    async code => {
      const app = setup(['d1', 'd2'], { d1: failure(code) });

      const result = await sendQueuedDictations(app);

      expect(result).toEqual({ sent: 0, refused: 0, stoppedBy: code });
      expect(app.waiting().map(item => item.id)).toEqual(['d1', 'd2']);
      expect(app.removed).toEqual([]);
    },
  );

  it('a server that cannot read it now (a 5xx) is retried: what was said is never lost', async () => {
    const app = setup(['d1'], { d1: failure('SERVER_ERROR') });
    await sendQueuedDictations(app);

    expect(app.waiting()).toHaveLength(1);
    expect(app.refused.size).toBe(0);
  });

  it('a refusal for good keeps the recording and its file with the reason, and goes on with the next', async () => {
    const app = setup(['d1', 'd2'], { d1: failure('FORBIDDEN') });

    const result = await sendQueuedDictations(app);

    expect(result).toEqual({ sent: 1, refused: 1, stoppedBy: null });
    expect(app.refused.get('d1')).toBe(DictationRefusal.NOT_ALLOWED);
    expect(app.removed).toEqual(['onsite/media/d2.m4a']);
  });

  it('a recording the server cannot accept is refused with its own reason', async () => {
    const app = setup(['d1'], { d1: failure('BAD_REQUEST') });

    await sendQueuedDictations(app);

    expect(app.refused.get('d1')).toBe(DictationRefusal.INVALID_AUDIO);
  });

  it('never throws, whatever the queue does', async () => {
    const app = setup(['d1']);
    (app.queue.pending as jest.Mock).mockImplementation(() => {
      throw new Error('disco lleno');
    });

    await expect(sendQueuedDictations(app)).resolves.toEqual({ sent: 0, refused: 0, stoppedBy: 'UNKNOWN' });
  });
});
