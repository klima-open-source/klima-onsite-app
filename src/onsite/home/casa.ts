/**
 * How the reporter's home reads, pure: the line under the project, the five
 * points of the moment, what is saved in the report, what the Jornada and
 * Avisos cards say and how the report just sent stands. Every line comes from
 * something real — the outbox, the attendance snapshot, the clock — and says
 * nothing when there is nothing to say.
 */
import {
  CHECKLIST,
  CHECKLIST_TITLES,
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
import { MediaKind } from '~/features/reports/types';
import type { ReportMoment } from '~/features/reports/types';
import { capitalize, joinedWithY } from '~/utils/string';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import { PendingReason } from '../report/capture-keeper';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { MENU_TEXTS } from '../menu/texts';
import type { HomeProject } from './my-project';
import { CASA_COPIED_TEXTS, CASA_TEXTS } from './texts';

/** What the shell knows of attendance on this phone (`AttendanceSnapshot`, counted). */
export interface AttendanceSummary {
  profiles: number;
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

/** «Reporte del mediodía». */
export function reportWindowLine(moment: ReportMoment): string {
  return capitalize(REPORT_MOMENT_NAMES[moment]);
}

/** One of the five points, as the guide shows it at a moment of the day. */
export interface GuidePoint {
  title: string;
  /** What to tell now (TR.1's words for the moment). */
  label: string;
  /** What counts as telling it. */
  help: string;
}

/**
 * The five points of the report of `moment`, from the shared checklist (TR.1):
 * the titles never change; what to tell and what counts follow the moment —
 * in the afternoon, «Qué sigue» is tomorrow.
 */
export function guideFor(moment: ReportMoment): GuidePoint[] {
  return CHECKLIST.map(item => ({
    title: CHECKLIST_TITLES[item],
    label: checklistLabel(item, moment),
    help: checklistHelp(item, moment),
  }));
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
 * (`pointState`): the points told, the titles of what was missing, and
 * whether nothing was. No sentence that asks to record again: after sending,
 * a new audio is a new report. Null with no review, one that could not be
 * done, one still due — and when nothing was heard (an inaudible note marks
 * no point, as on the web).
 */
export function heardOf(
  entry: Pick<OutboxEntry, 'review' | 'needsReview'>,
): { told: string[]; missing: string[]; complete: boolean } | null {
  if (entry.needsReview === true) return null;
  const marks = marksOnScreen(entry.review, false);
  if (!marks) return null;
  const titled = (state: PointState) =>
    CHECKLIST.filter(item => pointState(item, marks) === state).map(
      item => CHECKLIST_TITLES[item],
    );
  const told = titled(PointState.COVERED);
  const missing = titled(PointState.MISSING);
  if (told.length === 0 && missing.length === 0) return null;
  return { told, missing, complete: told.length === CHECKLIST.length };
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
