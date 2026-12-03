/**
 * What the card of «Foto del día» says on the home, from what the phone knows: the points the server named for this
 * person's obra (or the copy it kept), the day it is, and the frames this person has waiting to go out.
 *
 * The rules (decisions of the owner):
 * - the person asked is anyone who reports on the obra; once the server says a point is covered today the card stops
 *   asking for it — the answer is the server's, read when there is signal;
 * - without signal, nothing is known to be covered, so the card keeps asking: a duplicate frame is fine;
 * - a frame this person already took and has waiting is said («Guardada…»), and the action stays;
 * - an obra with no point shows nothing, except to its resident, who is offered to create one — and only once the
 *   phone knows the obra has none: before it knows anything (a first start with no signal) the card is not there;
 * - a frame the server refused for good is said first, with the reason, and the person lets it go: a photo someone
 *   took is never dropped without telling them.
 */
import type { PhotoRefusal } from '~/features/fotograma/rules';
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
  /** A photo the server refused for good is waiting for the person to read why and let it go. */
  REFUSED = 'refused',
}

/** What the card opens: taking the photo of a point, or creating the first point. */
export enum PhotoFlowMode {
  CAPTURE = 'capture',
  CREATE = 'create',
}

/** Where the resident is in making the photo she just took the point's reference: asked, asking to be sure, chosen. */
export enum ReferenceStep {
  OFFERED = 'offered',
  ASKING = 'asking',
  CHOSEN = 'chosen',
}

export interface PhotoCard {
  state: PhotoCardState;
  /** The point the card is about; null for `HIDDEN`, `CREATE`, `COVERED` and `REFUSED`. */
  point: TodayPhotoPoint | null;
  /** Why the first refused photo was refused; set only for `REFUSED`. */
  refusal: PhotoRefusal | null;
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
  /** The reasons of the frames the server refused for good, oldest first. */
  refusals?: readonly PhotoRefusal[];
}

const card = (
  state: PhotoCardState,
  point: TodayPhotoPoint | null = null,
  refusal: PhotoRefusal | null = null,
): PhotoCard => ({ state, point, refusal });

export function photoCardOf(input: PhotoCardInput): PhotoCard {
  const refused = input.refusals?.[0];
  if (refused !== undefined) return card(PhotoCardState.REFUSED, null, refused);
  const { answer } = input;
  // Nothing is known yet: not «there are no points», so nothing is offered, not even creating one.
  if (!answer) return card(PhotoCardState.HIDDEN);
  if (answer.points.length === 0) {
    return card(input.canCreate ? PhotoCardState.CREATE : PhotoCardState.HIDDEN);
  }
  // A copy of an earlier day says nothing about today: its points are asked again.
  const fresh = answer.today === input.today;
  const open = answer.points.filter(point => !(fresh && point.covered));
  if (open.length === 0) return card(PhotoCardState.COVERED);
  const queued = new Set(input.queuedPointIds);
  const unqueued = open.find(point => !queued.has(point.id));
  if (unqueued) return card(PhotoCardState.ASK, unqueued);
  return card(PhotoCardState.QUEUED, open[0] ?? null);
}

