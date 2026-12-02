/**
 * How the reporter's home reads, pure: the line under the project, the five
 * points of the moment, what is saved in the report, what the Jornada and
 * Avisos cards say and how the report just sent stands. Every line comes from
 * something real — the outbox, the attendance snapshot, the clock — and says
 * nothing when there is nothing to say.
 */
import { REPORT_MOMENT_NAMES } from '~/features/reports/labels';
import { momentOf } from '~/features/reports/moments';
import { isWaiting, SyncStage } from '~/features/reports/outbox';
import type { OutboxEntry, OutboxMedia } from '~/features/reports/outbox';
import { MediaKind, ReportMoment } from '~/features/reports/types';
import { capitalize } from '~/utils/string';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import { PendingReason } from '../report/capture-keeper';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { MENU_TEXTS } from '../menu/texts';
import type { HomeProject } from './my-project';
import {
  CASA_COPIED_TEXTS,
  CASA_TEXTS,
  GUIDE_NEXT_AT_CLOSING,
  GUIDE_POINTS,
} from './texts';
import type { GuidePoint } from './texts';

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

/** The five points; in the closing report of the day (the afternoon's), «Qué sigue» is tomorrow's plan. */
export function guidePointsFor(moment: ReportMoment): readonly GuidePoint[] {
  if (moment !== ReportMoment.AFTERNOON) return GUIDE_POINTS;
  return GUIDE_POINTS.map((point, index) =>
    index === 1 ? { ...point, detail: GUIDE_NEXT_AT_CLOSING } : point,
  );
}

function counted(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

/** «1 audio y 2 fotos», «2 audios», «1 foto»; empty when nothing is captured. */
export function capturedLine(
  media: readonly Pick<OutboxMedia, 'kind'>[],
): string {
  const audios = media.filter(item => item.kind === MediaKind.AUDIO).length;
  const photos = media.filter(item => item.kind === MediaKind.PHOTO).length;
  const parts = [
    audios > 0 ? counted(audios, 'audio', 'audios') : null,
    photos > 0 ? counted(photos, 'foto', 'fotos') : null,
  ].filter((part): part is string => part !== null);
  return parts.join(' y ');
}

/** «Guardado: 1 audio y 2 fotos»: what the report on screen holds on the phone. */
export function savedLine(media: readonly Pick<OutboxMedia, 'kind'>[]): string {
  const line = capturedLine(media);
  return line ? `Guardado: ${line}` : '';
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

/** The Avisos card's line, from the outbox: a report that needs looking at, sending, kept, or all sent. */
export function avisosLine(snapshot: OutboxSnapshot): string {
  if (snapshot.lastError?.kind === OutboxProblemKind.NEEDS_ATTENTION) {
    return CASA_COPIED_TEXTS.reportFailed;
  }
  if (snapshot.sendingNow) return CASA_COPIED_TEXTS.sending;
  if (snapshot.pendingMine > 0) {
    return CASA_TEXTS.reportsKept(snapshot.pendingMine);
  }
  return CASA_TEXTS.allSent;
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
