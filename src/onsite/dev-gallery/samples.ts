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
import {
  BlockerStatus,
  MediaKind,
  ReportType,
  VarianceReason,
} from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import { PhotoRefusal } from '~/features/fotograma/rules';
import type { TodayPhotoPoint } from '~/features/fotograma/types';
import { milestoneStatus } from '~/features/schedule/progress';
import type {
  MilestoneProgress,
  ScheduleActivity,
  ScheduleSupply,
} from '~/features/schedule/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { todayIn } from '~/utils/date';
import { jornadaOf } from '../../day/month-overtime';
import type { Jornada } from '../../day/month-overtime';
import { MarkKind } from '../../day/types';
import type { DayMark } from '../../day/types';
import { sentStateOf } from '../home/casa';
import type { AttendanceSummary } from '../home/casa';
import type { HomeProject } from '../home/my-project';
import type { RequestsView } from '../notices/use-my-requests';
import type { ScheduleCopy } from '../schedule/schedule-store';
import type { OnTimeView } from '../on-time/use-my-on-time';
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
import { PhotoCardState } from '../photo-day/photo-day';
import type { PhotoCard } from '../photo-day/photo-day';

export const SAMPLE_USER: User = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'residente.prueba@example.com',
  name: 'Residente de prueba',
  role: UserRole.RESIDENT,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

/** Whose home each sample home is: the role under the logo says it. */
export const SAMPLE_USER_OF: Record<ReportType, User> = {
  [ReportType.SITE]: SAMPLE_USER,
  [ReportType.SAFETY]: {
    ...SAMPLE_USER,
    email: 'sst.prueba@example.com',
    name: 'SST de prueba',
    role: UserRole.SAFETY_OFFICER,
  },
  [ReportType.STORE]: {
    ...SAMPLE_USER,
    email: 'almacenista.prueba@example.com',
    name: 'Almacenista de prueba',
    role: UserRole.STOREKEEPER,
  },
};

export const SAMPLE_PROJECT: HomeProject = {
  id: '00000000-0000-4000-8000-000000000054',
  code: '0000',
  name: 'Obra de prueba',
};

export const SAMPLE_ATTENDANCE: AttendanceSummary = {
  profiles: 1,
  ownerPersonaId: 1,
  ownerName: SAMPLE_USER.name ?? null,
  waiting: 0,
};

/** The storekeeper's own profile: the store's home never wears the resident's name. */
export const SAMPLE_STORE_ATTENDANCE: AttendanceSummary = {
  ...SAMPLE_ATTENDANCE,
  ownerName: 'Almacenista de prueba',
};

/** The gallery's fixed day for the hours: a Thursday, with a week and a month behind it. */
export const SAMPLE_DAY = '2026-12-10';

function sampleMark(kind: MarkKind, date: string, time: string): DayMark {
  return { kind, at: `${date}T${time}:00-05:00`, sent: true };
}

/** Earlier days of the sample month: two with entry and exit (2 h 30 min and 3 h 12 min over), one without exit. */
const SAMPLE_EARLIER_MARKS: DayMark[] = [
  sampleMark(MarkKind.ENTRADA, '2026-12-07', '07:00'),
  sampleMark(MarkKind.SALIDA, '2026-12-07', '17:30'),
  sampleMark(MarkKind.ENTRADA, '2026-12-08', '06:30'),
  sampleMark(MarkKind.SALIDA, '2026-12-08', '17:42'),
  sampleMark(MarkKind.ENTRADA, '2026-12-09', '07:05'),
];

function sampleJornada(marks: DayMark[], now: string): Jornada {
  return jornadaOf({
    marks,
    today: SAMPLE_DAY,
    now: new Date(`${SAMPLE_DAY}T${now}:00-05:00`),
  });
}

/** The hours in each state the card and «Jornada» show. */
export const SAMPLE_JORNADAS = {
  /** No mark today, nor this month. */
  none: sampleJornada([], '09:00'),
  /** Entered at 7:02, 9 h 12 min ago: past the reference. */
  running: sampleJornada(
    [
      ...SAMPLE_EARLIER_MARKS,
      sampleMark(MarkKind.ENTRADA, SAMPLE_DAY, '07:02'),
    ],
    '16:14',
  ),
  /** Entered and left today. */
  closed: sampleJornada(
    [
      ...SAMPLE_EARLIER_MARKS,
      sampleMark(MarkKind.ENTRADA, SAMPLE_DAY, '06:58'),
      sampleMark(MarkKind.SALIDA, SAMPLE_DAY, '17:26'),
    ],
    '18:00',
  ),
} satisfies Record<string, Jornada>;

/** What the sample person asked for in her reports: one still open, two resolved. */
const SAMPLE_REQUEST_ITEMS: MyBlocker[] = [
  {
    id: 'muestra-pedido-1',
    description: 'Prensaestopas BT de prueba',
    category: VarianceReason.MATERIALS,
    status: BlockerStatus.OPEN,
    openedAt: '2026-12-08T12:10:00.000Z',
    closedAt: null,
    closedByName: null,
  },
  {
    id: 'muestra-pedido-2',
    description: 'Cable de 4 mm de prueba',
    category: VarianceReason.MATERIALS,
    status: BlockerStatus.CLOSED,
    openedAt: '2026-12-07T12:20:00.000Z',
    closedAt: '2026-12-09T22:05:00.000Z',
    closedByName: 'Coordinador de prueba',
  },
  {
    id: 'muestra-pedido-3',
    description: 'Permiso de prueba del predio 3',
    category: VarianceReason.PERMITS,
    status: BlockerStatus.CLOSED,
    openedAt: '2026-12-01T13:00:00.000Z',
    closedAt: '2026-12-04T21:30:00.000Z',
    closedByName: SAMPLE_USER.name ?? null,
  },
];

const SAMPLE_COPY = {
  items: SAMPLE_REQUEST_ITEMS,
  fetchedAt: '2026-12-10T15:20:00.000Z',
};

/** «Lo que pediste» in each state «Avisos» shows. */
export const SAMPLE_REQUESTS = {
  fresh: {
    available: true,
    copy: SAMPLE_COPY,
    changed: [],
    fresh: true,
    failed: false,
  },
  /** No signal: the copy kept on the phone. */
  kept: {
    available: true,
    copy: SAMPLE_COPY,
    changed: [],
    fresh: false,
    failed: true,
  },
  looking: {
    available: true,
    copy: null,
    changed: [],
    fresh: false,
    failed: false,
  },
  empty: {
    available: true,
    copy: { items: [], fetchedAt: SAMPLE_COPY.fetchedAt },
    changed: [],
    fresh: true,
    failed: false,
  },
} satisfies Record<string, RequestsView>;

/** «Reportes a tiempo» in each state «Mi registro» shows: this session's count, the copy kept without signal, nothing expected yet. */
export const SAMPLE_ON_TIME = {
  fresh: {
    copy: {
      count: { month: '2026-12', onTime: 23, expected: 24 },
      fetchedAt: '2026-12-10T15:20:00.000Z',
    },
    fresh: true,
  },
  kept: {
    copy: {
      count: { month: '2026-12', onTime: 22, expected: 23 },
      fetchedAt: '2026-12-09T22:40:00.000Z',
    },
    fresh: false,
  },
  /** The storekeeper's: one report a day. */
  store: {
    copy: {
      count: { month: '2026-12', onTime: 7, expected: 8 },
      fetchedAt: '2026-12-10T15:20:00.000Z',
    },
    fresh: true,
  },
  nothingExpected: {
    copy: {
      count: { month: '2026-12', onTime: 0, expected: 0 },
      fetchedAt: '2026-12-10T15:20:00.000Z',
    },
    fresh: true,
  },
} satisfies Record<string, OnTimeView>;

/** The two resolutions the sample person has not seen yet: the Avisos card counts them. */
export const SAMPLE_RESOLVED: readonly MyBlocker[] =
  SAMPLE_REQUEST_ITEMS.filter(item => item.status === BlockerStatus.CLOSED);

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

/** What the entry screens draw, with a made-up person and a made-up authorization: nothing here is read from the phone. */
export const SAMPLE_CLAIM = {
  profile: {
    personaId: 0,
    name: 'Persona de prueba',
    cedulaLast4: '0000',
    markedToday: true,
  },
  consent: {
    version: '2026-01-01',
    text: 'Texto de prueba de la autorización de datos: aquí va el texto que aprueba jurídica.',
  },
  filledLogin: {
    cedula: '',
    key: '',
    pin: '1357',
    pinRepeat: '',
    consent: false,
  },
  filledFirstTime: {
    cedula: '',
    key: '48291637',
    pin: '2468',
    pinRepeat: '2468',
    consent: true,
  },
} as const;

/** The point «Foto del día» asks about in the gallery. */
export const SAMPLE_PHOTO_POINT: TodayPhotoPoint = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'Entrada',
  hint: 'Desde el portón, mirando a la mesa 1',
  covered: false,
  referenceKey: 'ref-sample',
};

/** The card in each of its states, as the home shows it. */
export const SAMPLE_PHOTO_CARDS: Record<
  'create' | 'ask' | 'covered' | 'queued' | 'refused',
  PhotoCard
> = {
  create: { state: PhotoCardState.CREATE, point: null, refusal: null },
  ask: { state: PhotoCardState.ASK, point: SAMPLE_PHOTO_POINT, refusal: null },
  covered: { state: PhotoCardState.COVERED, point: null, refusal: null },
  queued: {
    state: PhotoCardState.QUEUED,
    point: SAMPLE_PHOTO_POINT,
    refusal: null,
  },
  refused: {
    state: PhotoCardState.REFUSED,
    point: null,
    refusal: PhotoRefusal.POINT_RETIRED,
  },
};

/** One grey pixel: stands in for the reference and for the photo, which the gallery never takes. */
export const SAMPLE_PHOTO_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mO0trb+DwAEVgJkSbZHrwAAAABJRU5ErkJggg==';

function milestone(
  name: string,
  progress: number | null,
  expected: number | null,
  delayed = false,
): MilestoneProgress {
  return {
    name,
    progress,
    expected,
    delta: progress !== null && expected !== null ? progress - expected : null,
    status: milestoneStatus(progress, expected),
    plannedEnd: '2026-12-20',
    projectedEnd: delayed ? '2027-01-12' : null,
    delayed,
  };
}

/** The milestones of the sample obra, as the server sends them: most behind first, the one without a plan last. */
export const SAMPLE_MILESTONES: MilestoneProgress[] = [
  milestone('Cableado', 25, 50, true),
  milestone('Montaje', 40, 41),
  milestone('Hincado', 70, 55),
  milestone('Puesta a tierra', 5, null),
];

/** The construction activities of the sample obra, in the order of their breakdown: done, moving and not begun. */
export const SAMPLE_ACTIVITIES: ScheduleActivity[] = [
  { name: 'Obra civil', edt: '6.1.1', progress: 100 },
  { name: 'Cimentaciones', edt: '6.1.6', progress: 39 },
  { name: 'Montaje de estructura', edt: '6.1.7', progress: 12.5 },
  { name: 'Instalación DC', edt: '6.3.2', progress: 0 },
];

/** The supplies of the sample obra as Solarverso words them. */
export const SAMPLE_SUPPLIES: ScheduleSupply[] = [
  {
    name: 'Inversores',
    text: 'Buscando Booking, llegada al proyecto 2999-12-17',
  },
  { name: 'Paneles', text: 'En zona franca, llegada al proyecto 2999-12-04' },
  { name: 'Shelter', text: 'Booking, sin fecha de llegada definida' },
];

/**
 * The schedule of the sample obra as read `daysAgo` days ago (and so as the phone holds it); `withReport` false is an
 * obra whose project report has not been read yet: milestones only.
 */
export function sampleScheduleCopy(
  daysAgo: number,
  milestones: MilestoneProgress[] = SAMPLE_MILESTONES,
  withReport = true,
): ScheduleCopy {
  const readAt = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return {
    schedule: {
      projectId: SAMPLE_PROJECT.id,
      progress: 61.5,
      milestones,
      activities: withReport ? SAMPLE_ACTIVITIES : [],
      plannedOperationDate: withReport ? '2027-03-04' : null,
      supplies: withReport ? SAMPLE_SUPPLIES : [],
      syncedAt: readAt.toISOString(),
    },
    fetchedAt: new Date().toISOString(),
  };
}

/** The same obra with the long names real ones have: what the card cuts short and the screen wraps. */
export function sampleLongNamesCopy(daysAgo: number): ScheduleCopy {
  const base = sampleScheduleCopy(daysAgo);
  return {
    ...base,
    schedule: {
      ...base.schedule,
      milestones: [
        {
          ...SAMPLE_MILESTONES[0]!,
          name: 'Fase de Precomisionamiento y puesta en servicio',
        },
      ],
      activities: [
        {
          name: 'Adecuación de terreno y vía de acceso',
          edt: '6.1.1',
          progress: 39,
        },
        { name: 'Fase de Precomisionamiento', edt: '6.9', progress: 0 },
      ],
      supplies: [
        {
          name: 'Transformador de potencia de 2.5 MVA',
          text: 'En zona franca de Cartagena, pendiente de nacionalización y transporte terrestre, llegada al proyecto 2999-12-17',
        },
      ],
    },
  };
}

/** An obra Solarverso has not been read for yet. */
export const SAMPLE_SCHEDULE_NONE: ScheduleCopy = {
  schedule: {
    projectId: SAMPLE_PROJECT.id,
    progress: null,
    milestones: [],
    activities: [],
    plannedOperationDate: null,
    supplies: [],
    syncedAt: null,
  },
  fetchedAt: new Date().toISOString(),
};
