/**
 * What the card of «Foto del día» says on the home, from what the phone knows: the points the server named for this
 * person's obra (or the copy it kept), the day it is, and the frames this person has waiting to go out.
 *
 * The rules (decisions of the owner):
 * - the person asked is anyone who reports on the obra; once the server says a point is covered today the card stops
 *   asking for it — the answer is the server's, read when there is signal;
 * - without signal, nothing is known to be covered, so the card keeps asking: a duplicate frame is fine;
 * - a frame this person already took and has waiting is said («Guardada…»), and the action stays;
 * - an obra with no point shows nothing, except to its resident, who is offered to create one.
 */
import type {
  TodayPhotoPoint,
  TodayPhotoPoints,
} from '~/features/fotograma/types';

export enum PhotoCardState {
  /** Nothing at all on the home. */
  HIDDEN = 'hidden',
  /** The resident is offered to create the first point. */
  CREATE = 'create',
  /** A point is still to be photographed today. */
  ASK = 'ask',
  /** The person took it and it is still on the phone, waiting for signal. */
  QUEUED = 'queued',
  /** Every point has its photo for today. */
  COVERED = 'covered',
}

/** What the card opens: taking the photo of a point, or creating the first point. */
export enum PhotoFlowMode {
  CAPTURE = 'capture',
  CREATE = 'create',
}

export interface PhotoCard {
  state: PhotoCardState;
  /** The point the card is about; null for `HIDDEN`, `CREATE` and `COVERED`. */
  point: TodayPhotoPoint | null;
}

export interface PhotoCardInput {
  /** The person may create a point: the resident. */
  canCreate: boolean;
  /** The server's last answer about this person's obra, or the copy kept; null when there is none. */
  answer: TodayPhotoPoints | null;
  /** The Bogotá day on this phone now. */
  today: string;
  /** The points this person has a frame waiting for, taken today. */
  queuedPointIds: readonly string[];
}

export function photoCardOf(input: PhotoCardInput): PhotoCard {
  const { answer } = input;
  if (!answer || answer.points.length === 0) {
    return {
      state: input.canCreate ? PhotoCardState.CREATE : PhotoCardState.HIDDEN,
      point: null,
    };
  }
  // A copy of an earlier day says nothing about today: its points are asked again.
  const fresh = answer.today === input.today;
  const open = answer.points.filter(point => !(fresh && point.covered));
  if (open.length === 0) {
    return { state: PhotoCardState.COVERED, point: null };
  }
  const queued = new Set(input.queuedPointIds);
  const unqueued = open.find(point => !queued.has(point.id));
  if (unqueued) return { state: PhotoCardState.ASK, point: unqueued };
  return { state: PhotoCardState.QUEUED, point: open[0] ?? null };
}
