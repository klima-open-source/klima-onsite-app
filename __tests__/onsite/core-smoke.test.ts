/**
 * @jest-environment node
 */
import type {
  OutboxEntry,
  OutboxStore,
  ReportsGateway,
} from '~/features/reports/outbox';
import type { ReviewOutcome } from '~/features/reports/review';
import type { ReportSubmission } from '~/features/reports/schemas';
import { ChecklistItem } from '~/features/reports/checklist';
import { syncOutbox, SyncStage } from '~/features/reports/outbox';
import {
  listTitle,
  PrimaryAction,
  primaryAction,
  ScreenBand,
  screenBand,
} from '~/features/reports/report-screen';
import { ReviewStatus } from '~/features/reports/review';
import { MediaKind } from '~/features/reports/types';

const OWNER = 'ana';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const REVIEWED: ReviewOutcome = {
  status: ReviewStatus.REVIEWED,
  covered: [ChecklistItem.ATTENDANCE],
  missing: [ChecklistItem.OVERTIME],
  prompt: null,
  inaudible: false,
  unusablePhotoIds: [],
  summary: [],
  plan: [],
  tomorrowPlan: [],
};

function submission(): ReportSubmission {
  return {
    id: 'r1',
    projectId: 'p1',
    reportDate: '2026-11-27',
    capturedAt: '2026-11-27T15:00:00.000Z',
    weather: null,
    safetyTopic: null,
    onTrack: true,
    varianceReason: null,
    notes: null,
    tomorrowPlan: [],
    location: null,
    crew: [],
    activities: [],
    newBlockers: [],
    closedBlockerIds: [],
  };
}

describe('shared core in the native app', () => {
  it('syncOutbox sends a pending entry through the four steps', async () => {
    const entries = new Map<string, OutboxEntry>([
      [
        'r1',
        {
          ownerId: OWNER,
          submission: submission(),
          media: [
            {
              id: 'm1',
              kind: MediaKind.PHOTO,
              mime: 'image/jpeg',
              uploaded: false,
            },
          ],
          stage: SyncStage.PENDING,
          lastError: null,
          residentText: 'Hoy éramos 4.',
          needsReview: true,
          review: null,
        },
      ],
    ]);
    const files = new Map([['m1', new Blob(['x'])]]);
    const store: OutboxStore = {
      list: async () => [...entries.values()].map(item => clone(item)),
      save: async item => {
        entries.set(item.submission.id, clone(item));
      },
      update: async (id, change) => {
        const item = entries.get(id);
        if (item) {
          change(item);
        }
      },
      remove: async id => {
        entries.delete(id);
      },
      readBlob: async id => files.get(id) ?? null,
      removeBlob: async id => {
        files.delete(id);
      },
    };
    const calls: string[] = [];
    const gateway: ReportsGateway = {
      submit: async () => {
        calls.push('submit');
      },
      uploadMedia: async () => {
        calls.push('media');
      },
      review: async () => {
        calls.push('review');
        return REVIEWED;
      },
      publish: async () => {
        calls.push('publish');
      },
    };

    const result = await syncOutbox(store, gateway, OWNER);

    expect(calls).toEqual(['submit', 'media', 'review', 'publish']);
    expect(result.sent).toBe(1);
    expect(entries.get('r1')?.stage).toBe(SyncStage.DONE);
  });

  it('the report screen rules run unchanged', () => {
    expect(primaryAction({ said: false, review: null })).toBe(
      PrimaryAction.RECORD,
    );
    expect(listTitle(null)).toBe('Cuenta en el audio:');
    expect(
      screenBand({
        sessionExpired: false,
        reportFailed: false,
        fileSkipped: false,
        stuck: false,
        offline: true,
      }),
    ).toBe(ScreenBand.OFFLINE);
  });
});
