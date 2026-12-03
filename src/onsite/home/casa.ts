/**
 * How the reporter's home reads, pure: the line under the project, the points
 * of the report of the moment — the resident's five, the SST's five or the
 * storekeeper's four, always the shared list's (`checklistFor`) — what is
 * saved in the report, what the Jornada and Avisos cards say and how the
 * report just sent stands. Every line comes from something real — the outbox,
 * the attendance snapshot, the clock — and says nothing when there is nothing
 * to say.
 */
import { ROLE_LABELS } from '~/config/permissions';
import {
  CHECKLIST_TITLES,
  checklistFor,
  checklistHelp,
  checklistLabel,
} from '~/features/reports/checklist';
import { REPORT_MOMENT_NAMES } from '~/features/reports/labels';
import { momentOf } from '~/features/reports/moments';
import { isWaiting, SyncStage } from '~/features/reports/outbox';
import type { OutboxEntry, OutboxMedia } from '~/features/reports/outbox';
import {
  marksOnScreen,
  PointState,
  pointState,
} from '~/features/reports/report-screen';
import { MediaKind, ReportType } from '~/features/reports/types';
import type { ReportMoment } from '~/features/reports/types';
import type { User, UserRole } from '~/types/user';
import { capitalize, joinedWithY } from '~/utils/string';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import { reviewTypeOf } from '../outbox/review-points';
import { PendingReason } from '../report/capture-keeper';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { MENU_TEXTS } from '../menu/texts';
import { STORE_TEXTS } from '../store/texts';
import type { HomeProject } from './my-project';
import { CASA_COPIED_TEXTS, CASA_TEXTS } from './texts';

/** What the shell knows of attendance on this phone (`AttendanceSnapshot`, counted). */
export interface AttendanceSummary {
  profiles: number;
  /** The attendance module's current profile (a local id of this phone's attendance): whose hours «Jornada» shows. */
  ownerPersonaId: number | null;
  ownerName: string | null;
  /** Marks of any profile on this phone not sent yet. */
  waiting: number;
}

/** «0054 · Magangué Occidente». */
export function projectLabel(project: HomeProject): string {
  return `${project.code} · ${project.name}`;
}

/**
 * The report a moment belongs to: the one in progress by its first capture —
 * a report started at 10:58 is still the morning's at 11:03 — before any, by now.
 */
export function momentOnScreen(
  inProgress: Pick<OutboxEntry, 'submission'> | undefined,
  now: Date,
): ReportMoment {
  return momentOf(inProgress ? inProgress.submission.capturedAt : now);
}

/** The role in plain Spanish, as the app names roles («Residente», «SST», «Almacenista»): under the logo on a home. */
export function roleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

/** The most letters of a person's avatar. */
const INITIALS_MAX = 2;

/**
 * The letters of the round avatar: the first of the first two words of the
 * name («Ana María Pérez» → «AM»), the first letter of the email when there is
 * no name, «?» when there is neither.
 */
export function personInitials(person: Pick<User, 'name' | 'email'>): string {
  const source = person.name?.trim() || person.email.trim();
  const letters = source
    .split(/\s+/)
    .map(word => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase()
    .slice(0, INITIALS_MAX);
  return letters || '?';
}

const REPORT_LINE: Record<ReportType, (moment: ReportMoment) => string> = {
  [ReportType.SITE]: moment => capitalize(REPORT_MOMENT_NAMES[moment]),
  [ReportType.SAFETY]: moment => CASA_TEXTS.safetyWindow[moment],
  // One a day, from 11:00: the hour does not name it.
  [ReportType.STORE]: () => STORE_TEXTS.reportTitle,
};

/** «Reporte del mediodía», «Reporte de seguridad de la mañana», «Reporte del almacén». */
export function reportWindowLine(
  type: ReportType,
  moment: ReportMoment,
): string {
  return REPORT_LINE[type](moment);
}

/** One of the points, as the guide shows it at a moment of the day. */
export interface GuidePoint {
  title: string;
  /** What to tell now (the shared list's words for the moment). */
  label: string;
  /** What counts as telling it. */
  help: string;
}

/**
 * The points of a report of `type` at `moment`, from the shared checklist:
 * the titles never change; what to tell and what counts follow the moment —
 * in the afternoon, the resident's «Qué sigue» is tomorrow, and the SST's
 * «Pendientes» is what is left.
 */
export function guideFor(type: ReportType, moment: ReportMoment): GuidePoint[] {
  return checklistFor(type).map(item => ({
    title: CHECKLIST_TITLES[item],
    label: checklistLabel(item, moment),
    help: checklistHelp(item, moment),
  }));
}

/**
 * The line of the «Qué contar» card: the resident's approved short words
 * (prototype); for the SST and the store, the shared titles of their points.
 */
export function guideLine(type: ReportType): string {
  if (type === ReportType.SITE) return CASA_TEXTS.guideLine;
  return checklistFor(type)
    .map(item => CHECKLIST_TITLES[item])
    .join(' · ');
}

/** «1 audio y 2 fotos», «2 audios», «1 foto»; empty when nothing is captured. */
export function capturedLine(
  media: readonly Pick<OutboxMedia, 'kind'>[],
): string {
  const audios = media.filter(item => item.kind === MediaKind.AUDIO).length;
  const photos = media.filter(item => item.kind === MediaKind.PHOTO).length;
  return joinedWithY(
    [
      audios > 0 ? CASA_TEXTS.audios(audios) : null,
      photos > 0 ? CASA_TEXTS.photos(photos) : null,
    ].filter((part): part is string => part !== null),
  );
}

/**
 * What the review of a report heard, after ENVIAR — only once it covers
 * everything captured (`marksOnScreen`), and by the web's own marks
 * (`pointState`): the points told, the titles of what was missing, whether
 * nothing was, and whose report it was — read against the list its points
 * belong to (`reviewTypeOf`), never another one. No sentence that asks to
 * record again: after sending, a new audio is a new report. Null with no
 * review, one that could not be done, one still due, one whose points are of
 * no single list — and when nothing was heard (an inaudible note marks no
 * point, as on the web).
 */
export function heardOf(entry: Pick<OutboxEntry, 'review' | 'needsReview'>): {
  told: string[];
  missing: string[];
  complete: boolean;
  type: ReportType;
} | null {
  if (entry.needsReview === true) return null;
  const marks = marksOnScreen(entry.review, false);
  if (!marks) return null;
  const type = reviewTypeOf(marks);
  if (type === null) return null;
  const list = checklistFor(type);
  const titled = (state: PointState) =>
    list
      .filter(item => pointState(item, marks) === state)
      .map(item => CHECKLIST_TITLES[item]);
  const told = titled(PointState.COVERED);
  const missing = titled(PointState.MISSING);
  if (told.length === 0 && missing.length === 0) return null;
  return { told, missing, complete: told.length === list.length, type };
}

/**
 * The Jornada card's line, from the attendance snapshot only: marks waiting to
 * go out, no face enrolled, whose profile this is — or, with nothing known, the
 * neutral invitation.
 */
export function jornadaLine(attendance: AttendanceSummary | null): string {
  if (!attendance) return CASA_TEXTS.jornadaNeutral;
  if (attendance.waiting > 0)
    return CASA_TEXTS.marksWaiting(attendance.waiting);
  if (attendance.profiles === 0) return MENU_TEXTS.enrollFace;
  return attendance.ownerName
    ? MENU_TEXTS.profileOf(attendance.ownerName)
    : CASA_TEXTS.jornadaNeutral;
}

/** The Avisos card's line, from the outbox: a report that needs looking at, sending, kept, all sent — or, before the counts are read, a neutral line. */
export function avisosLine(snapshot: OutboxSnapshot): string {
  if (snapshot.lastError?.kind === OutboxProblemKind.NEEDS_ATTENTION) {
    return CASA_COPIED_TEXTS.reportFailed;
  }
  if (snapshot.sendingNow) return CASA_COPIED_TEXTS.sending;
  if (snapshot.pendingMine > 0) {
    return CASA_TEXTS.reportsKept(snapshot.pendingMine);
  }
  // «Todo enviado» only from counts that were read: an unread 0 is not «nothing waiting».
  return snapshot.countsKnown ? CASA_TEXTS.allSent : CASA_TEXTS.outboxUnknown;
}

/** How the report just sent stands. */
export enum SentState {
  /** It went out. */
  SENT = 'sent',
  /** On its way right now. */
  SENDING = 'sending',
  /** Saved on the phone; it goes by itself when there is signal. */
  WAITING = 'waiting',
  /** Refused, or held for lack of access: a person has to look. */
  ATTENTION = 'attention',
}

/**
 * The web's `sentCard` read from the entry itself: «Enviado» only once it
 * went out, «Enviando…» while the outbox is sending, otherwise saved — and a
 * report the server refused or held is never «Enviado».
 */
export function sentStateOf(
  entry: OutboxEntry | undefined,
  sendingNow: boolean,
): SentState | null {
  if (!entry) return null;
  if (entry.stage === SyncStage.REJECTED || entry.accessRefused) {
    return SentState.ATTENTION;
  }
  if (!isWaiting(entry)) return SentState.SENT;
  return sendingNow ? SentState.SENDING : SentState.WAITING;
}

export const SENT_TITLE: Record<SentState, string> = {
  [SentState.SENT]: CASA_COPIED_TEXTS.sent,
  [SentState.SENDING]: CASA_COPIED_TEXTS.sending,
  [SentState.WAITING]: CASA_COPIED_TEXTS.waiting,
  [SentState.ATTENTION]: CASA_COPIED_TEXTS.reportFailed,
};

/** What a capture the phone could not keep allows, by why it is pending. */
export interface PendingChoices {
  /** «Reintentar» can help. */
  retry: boolean;
  /** «Descartar» is offered (always asked twice). */
  discard: boolean;
  /** The file is still on the phone: «Tu audio de 0:42 sigue aquí.». */
  stillHere: boolean;
}

const PENDING_CHOICES: Record<PendingReason, PendingChoices> = {
  // The rules refuse it: trying again refuses it again.
  [PendingReason.REFUSED]: { retry: false, discard: true, stillHere: true },
  [PendingReason.NO_SPACE]: { retry: true, discard: true, stillHere: true },
  [PendingReason.NOT_KEPT]: { retry: true, discard: true, stillHere: true },
  // Still being written: in a moment «Reintentar» keeps it whole; nothing to discard while it grows.
  [PendingReason.STILL_WRITING]: {
    retry: true,
    discard: false,
    stillHere: true,
  },
  // Its file is gone: only letting it go helps, and it is not «aquí».
  [PendingReason.FILE_MISSING]: {
    retry: false,
    discard: true,
    stillHere: false,
  },
};

/** The choices of a pending capture; one from before reasons existed is read by its failure. */
export function pendingChoices(
  reason: PendingReason | undefined,
  refused: boolean,
): PendingChoices {
  if (reason) return PENDING_CHOICES[reason];
  return PENDING_CHOICES[
    refused ? PendingReason.REFUSED : PendingReason.NOT_KEPT
  ];
}
