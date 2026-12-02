/**
 * @jest-environment node
 */
import { CaptureFailure } from '~/features/reports/report-screen';
import { MediaKind } from '~/features/reports/types';
import { createPendingCaptures } from '../../../src/onsite/home/pending-captures';
import {
  DiscardOutcome,
  KeepStatus,
  PendingReason,
} from '../../../src/onsite/report/capture-keeper';
import type { PendingCapture } from '../../../src/onsite/report/capture-keeper';

function pendingOf(mediaId: string, message = 'No se pudo.'): PendingCapture {
  const self: PendingCapture = {
    status: KeepStatus.PENDING,
    failure: CaptureFailure.STORAGE,
    reason: PendingReason.NOT_KEPT,
    message,
    capture: {
      kind: MediaKind.AUDIO,
      mediaId,
      tmpPath: `/tmp/${mediaId}.m4a`,
      mime: 'audio/mp4',
    },
    retry: async () => self,
    discard: async () => DiscardOutcome.DISCARDED,
  };
  return self;
}

describe('the pending captures of the phone', () => {
  it('are held per person, oldest first, and one of the same media replaces the earlier', () => {
    const holder = createPendingCaptures();
    holder.hold('ana', pendingOf('m1'));
    holder.hold('ana', pendingOf('m2'));
    holder.hold('ana', pendingOf('m1', 'Otra vez.'));
    holder.hold('beto', pendingOf('m3'));
    expect(
      holder.of('ana').map(item => [item.capture.mediaId, item.message]),
    ).toEqual([
      ['m1', 'Otra vez.'],
      ['m2', 'No se pudo.'],
    ]);
    expect(holder.of('beto').map(item => item.capture.mediaId)).toEqual(['m3']);
    expect(holder.of('nadie')).toEqual([]);
  });

  it('a released one is gone, and only for its author', () => {
    const holder = createPendingCaptures();
    holder.hold('ana', pendingOf('m1'));
    holder.hold('beto', pendingOf('m1'));
    holder.release('ana', 'm1');
    expect(holder.of('ana')).toEqual([]);
    expect(holder.of('beto')).toHaveLength(1);
  });

  it('gives the same list until it changes, and tells who listens when it does', () => {
    const holder = createPendingCaptures();
    const listener = jest.fn();
    const stop = holder.subscribe(listener);
    const before = holder.of('ana');
    expect(holder.of('ana')).toBe(before);
    holder.hold('ana', pendingOf('m1'));
    expect(listener).toHaveBeenCalledTimes(1);
    const after = holder.of('ana');
    expect(after).not.toBe(before);
    expect(holder.of('ana')).toBe(after);
    holder.release('ana', 'nada');
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    holder.release('ana', 'm1');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
