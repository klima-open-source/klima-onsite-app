/**
 * Sample data for the development gallery — and only for it. Fixed, in
 * memory: nothing here reads or writes `onsite.db`, opens the recorder or the
 * camera, asks the network or the Keychain. The words the screens show are
 * their own (the texts modules); only the people, project and reports are made up.
 */
import { APP_TIME_ZONE } from '~/config/app';
import {
  ChecklistItem,
  SafetyPoint,
  StorePoint,
} from '~/features/reports/checklist';
import { PHOTOS_FULL_LINE } from '~/features/reports/media';
import { SyncStage } from '~/features/reports/outbox';
import type { OutboxEntry, OutboxMedia } from '~/features/reports/outbox';
import {
  CaptureFailure,
  storageFailureLine,
} from '~/features/reports/report-screen';
import { ReviewStatus } from '~/features/reports/review';
import { MediaKind } from '~/features/reports/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { todayIn } from '~/utils/date';
import { sentStateOf } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import type { HomeProject } from '../home/my-project';
import { RecorderPhase } from '../home/use-report';
import type { ReportView } from '../home/use-report';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import {
  DiscardOutcome,
  KeepStatus,
  PendingReason,
} from '../report/capture-keeper';
import type { PendingCapture } from '../report/capture-keeper';
import { CAPTURE_TEXTS } from '../report/texts';

export const SAMPLE_USER: User = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'residente.prueba@example.com',
  name: 'Residente de prueba',
  role: UserRole.RESIDENT,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

export const SAMPLE_PROJECT: HomeProject = {
  id: '00000000-0000-4000-8000-000000000054',
  code: '0000',
  name: 'Obra de prueba',
};

export const SAMPLE_ATTENDANCE: AttendanceSummary = {
  profiles: 1,
  ownerName: SAMPLE_USER.name ?? null,
  waiting: 0,
};

export const QUIET_OUTBOX: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};

export const UNREAD_OUTBOX: OutboxSnapshot = {
  ...QUIET_OUTBOX,
  countsKnown: false,
};

export const STUCK_OUTBOX: OutboxSnapshot = {
  ...QUIET_OUTBOX,
  pendingMine: 2,
  othersWaiting: 1,
  lastError: {
    kind: OutboxProblemKind.RETRY_LATER,
    message: 'No se pudo enviar todavía. Se intenta de nuevo solo.',
  },
};

export const REFUSED_OUTBOX: OutboxSnapshot = {
  ...QUIET_OUTBOX,
  pendingMine: 1,
  lastError: {
    kind: OutboxProblemKind.NEEDS_ATTENTION,
    message: 'El reporte de prueba no se pudo guardar en el servidor.',
  },
};

function media(kind: MediaKind, id: string, durationS?: number): OutboxMedia {
  return {
    id,
    kind,
    mime: kind === MediaKind.AUDIO ? 'audio/mp4' : 'image/jpeg',
    uploaded: false,
    ...(durationS === undefined ? {} : { durationS }),
  };
}

/** A report of the sample project, captured a few minutes ago. */
function entry(
  captured: OutboxMedia[],
  overrides: Partial<OutboxEntry> = {},
): OutboxEntry {
  const capturedAt = new Date(Date.now() - 5 * 60_000);
  return {
    ownerId: SAMPLE_USER.id,
    submission: {
      id: '00000000-0000-4000-8000-0000000000a1',
      projectId: SAMPLE_PROJECT.id,
      reportDate: todayIn(APP_TIME_ZONE, capturedAt),
      capturedAt: capturedAt.toISOString(),
      weather: null,
      safetyTopic: null,
      onTrack: null,
      varianceReason: null,
      notes: null,
      tomorrowPlan: [],
      location: null,
      crew: [],
      activities: [],
      newBlockers: [],
      closedBlockerIds: [],
    },
    media: captured,
    stage: SyncStage.PENDING,
    lastError: null,
    capturing: true,
    lastCaptureAt: new Date().toISOString(),
    residentText: null,
    needsReview: true,
    review: null,
    ...overrides,
  };
}

const CAPTURED = [
  media(MediaKind.AUDIO, 'muestra-audio-1', 42),
  media(MediaKind.PHOTO, 'muestra-foto-1'),
  media(MediaKind.PHOTO, 'muestra-foto-2'),
];

const PENDING_MESSAGE: Record<PendingReason, string> = {
  [PendingReason.REFUSED]: PHOTOS_FULL_LINE,
  [PendingReason.NO_SPACE]: storageFailureLine(
    CaptureFailure.STORAGE_FULL,
    null,
  ),
  [PendingReason.NOT_KEPT]: storageFailureLine(CaptureFailure.STORAGE, null),
  [PendingReason.STILL_WRITING]: CAPTURE_TEXTS.stillWriting,
  [PendingReason.FILE_MISSING]: CAPTURE_TEXTS.captureGone,
};

/** A capture the phone could not keep, for `reason`: its buttons do nothing here. */
export function samplePending(reason: PendingReason): PendingCapture {
  const photo = reason === PendingReason.REFUSED;
  const self: PendingCapture = {
    status: KeepStatus.PENDING,
    failure:
      reason === PendingReason.REFUSED
        ? CaptureFailure.REFUSED
        : reason === PendingReason.NO_SPACE
        ? CaptureFailure.STORAGE_FULL
        : CaptureFailure.STORAGE,
    reason,
    message: PENDING_MESSAGE[reason],
    capture: {
      kind: photo ? MediaKind.PHOTO : MediaKind.AUDIO,
      mediaId: `muestra-pendiente-${reason}`,
      tmpPath: '',
      mime: photo ? 'image/jpeg' : 'audio/mp4',
      ...(photo ? {} : { durationS: 37 }),
    },
    retry: async () => self,
    discard: async () => DiscardOutcome.DISCARDED,
  };
  return self;
}

const NOOP_REPORT: Pick<
  ReportView,
  | 'toggleRecording'
  | 'keepPhoto'
  | 'send'
  | 'retryPending'
  | 'discardPending'
  | 'tell'
  | 'finishCaptures'
> = {
  toggleRecording: () => undefined,
  keepPhoto: () => undefined,
  send: () => undefined,
  retryPending: () => undefined,
  discardPending: () => undefined,
  tell: () => undefined,
  finishCaptures: async () => undefined,
};

const IDLE: ReportView = {
  ...NOOP_REPORT,
  inProgress: undefined,
  sent: null,
  phase: RecorderPhase.IDLE,
  recordingSeconds: 0,
  pendings: [],
  problem: null,
  canSend: false,
  busy: false,
};

const HEARD_REVIEW: OutboxEntry['review'] = {
  status: ReviewStatus.REVIEWED,
  covered: [ChecklistItem.DONE, ChecklistItem.PLAN, ChecklistItem.PEOPLE],
  missing: [ChecklistItem.SUPPLIES],
  inaudible: false,
  prompt: null,
  summary: [],
  plan: [],
  tomorrowPlan: [],
  unusablePhotoIds: [],
};

/** What the review of an SST's report heard: all but what is pending. */
const SAFETY_HEARD_REVIEW: OutboxEntry['review'] = {
  ...HEARD_REVIEW,
  covered: [
    SafetyPoint.TALK,
    SafetyPoint.PROTECTION,
    SafetyPoint.HAZARDS,
    SafetyPoint.INCIDENTS,
  ],
  missing: [SafetyPoint.PENDING],
};

/** What the review of a store report heard: all but what does not add up. */
const STORE_HEARD_REVIEW: OutboxEntry['review'] = {
  ...HEARD_REVIEW,
  covered: [StorePoint.MOVEMENTS, StorePoint.RUNNING_LOW, StorePoint.EXPECTED],
  missing: [StorePoint.ISSUES],
};

/** The home just after ENVIAR, for a report as the outbox holds it. */
function sentReport(sent: OutboxEntry): ReportView {
  return { ...IDLE, sent: { entry: sent, state: sentStateOf(sent, false) } };
}

/** A report sent, gone out and heard by the review. */
function heard(review: OutboxEntry['review']): ReportView {
  return sentReport(
    entry(CAPTURED, {
      capturing: false,
      stage: SyncStage.DONE,
      needsReview: false,
      review,
    }),
  );
}

/** The report in each state the home can show. */
export const SAMPLE_REPORTS = {
  idle: IDLE,
  recording: {
    ...IDLE,
    phase: RecorderPhase.RECORDING,
    recordingSeconds: 72,
    busy: true,
  },
  savingAudio: { ...IDLE, phase: RecorderPhase.STOPPING, busy: true },
  captured: {
    ...IDLE,
    inProgress: entry(CAPTURED),
    canSend: true,
  },
  sentWaiting: sentReport(entry(CAPTURED, { capturing: false })),
  sentHeard: heard(HEARD_REVIEW),
  safetySentHeard: heard(SAFETY_HEARD_REVIEW),
  storeSentHeard: heard(STORE_HEARD_REVIEW),
} satisfies Record<string, ReportView>;

/** A report with a capture pending for `reason`. */
export function reportWithPending(reason: PendingReason): ReportView {
  return {
    ...IDLE,
    inProgress: entry(CAPTURED.slice(0, 1)),
    pendings: [samplePending(reason)],
  };
}
