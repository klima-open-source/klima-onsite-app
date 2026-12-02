/**
 * What the resident sees after each capture: which of the five points are
 * covered and which are missing — or, for the SST and the storekeeper, which
 * points of their own list. Nothing else — the review marks, it does not
 * write sentences.
 *
 * Claude says what it heard covered; the data has the last word only to add:
 * a list that has rows proves its point, so the same report always gets the
 * same marks. Pure: the server builds it, the phone shows it.
 */
import type { Extraction, ExtractionReply } from '~/features/reports/extraction'
import type { ReportPoint } from '~/features/reports/checklist'
import {
  checklistFor,
  ChecklistItem,
  missingLine,
  NoteMarker,
  pointOfBlocker,
  pointOfObservation,
  SafetyPoint,
  StorePoint,
} from '~/features/reports/checklist'
import { ReportMoment, ReportType, VarianceReason } from '~/features/reports/types'

export enum ReviewStatus {
  REVIEWED = 'revisado',
  /** Claude could not be reached or did not answer usably. Nothing is blocked by it. */
  UNAVAILABLE = 'no_disponible',
}

export interface ReviewOutcome {
  status: ReviewStatus
  /** Points of the report's list, in the list's order. */
  covered: ReportPoint[]
  missing: ReportPoint[]
  /**
   * The recording was empty or close to it. With nothing heard before it,
   * nothing was reviewed; after notes that were heard, the rest is what those said.
   */
  inaudible: boolean
  /**
   * Kept for the app cached on phones, whose review panel says "no falta nada"
   * whenever this is null: one sentence when something is missing or nothing
   * was heard, null otherwise. The screen shows it in its status line.
   */
  prompt: string | null
  // The other keys that app reads: always empty, nothing else is said any more.
  summary: string[]
  plan: string[]
  tomorrowPlan: string[]
  unusablePhotoIds: string[]
}

const INAUDIBLE_PROMPT = 'No te escuché bien. Acércate el teléfono y repítelo.'

/** Fewer letters and digits than this, across all the voice notes, is not a report. */
const MIN_SPOKEN_CHARS = 15

/** Letters and digits: what is left of a recording once its punctuation is gone. */
function spokenLength(transcript: string): number {
  return transcript.replace(/[^\p{L}\p{N}]/gu, '').length
}

/**
 * True when the voice notes say next to nothing — silence, wind, a machine —
 * and nothing was typed instead. Nothing recorded yet (a photo sent first) is
 * not a bad recording: there was nothing to hear.
 */
export function isInaudible(transcripts: readonly string[], residentText: string | null): boolean {
  if (residentText?.trim() || transcripts.length === 0) return false
  return spokenLength(transcripts.join('')) < MIN_SPOKEN_CHARS
}

/**
 * The last voice note came out with nothing in it. Judged once the report as a
 * whole was heard: what the earlier notes said still counts. Nothing at all,
 * not `MIN_SPOKEN_CHARS`, which is for the notes together: a note that answers
 * one point is short ("No faltó nadie."), and the transcription already
 * empties what was noise or invented over it.
 */
function lastNoteInaudible(transcripts: readonly string[], residentText: string | null): boolean {
  const last = transcripts.at(-1)
  return !residentText?.trim() && last !== undefined && spokenLength(last) === 0
}

/** Blockers that say how the site was found in the morning: damage, theft, the night's rain. */
const OVERNIGHT_CATEGORIES: readonly VarianceReason[] = [
  VarianceReason.WEATHER,
  VarianceReason.SECURITY,
  VarianceReason.LAND,
]

/**
 * Whether a note starts with the marker: at the start of the notes or of a
 * sentence, never inside another one («la interventoría llegó: a las 9»).
 */
function notesSay(notes: string | null, marker: NoteMarker): boolean {
  return (notes ?? '')
    .split(/[.;\n]+/)
    .some((note) => note.trim().toLowerCase().startsWith(marker.toLowerCase()))
}

/** What each point of the site report holds, as the data proves it at this moment of the day. */
function siteProofs(extraction: Extraction, moment: ReportMoment): Record<ChecklistItem, boolean> {
  const morning = moment === ReportMoment.MORNING
  const afternoon = moment === ReportMoment.AFTERNOON

  return {
    [ChecklistItem.DONE]:
      extraction.activities.some((activity) => !activity.planned) ||
      extraction.achievements.length > 0 ||
      (morning &&
        (extraction.weather !== null ||
          extraction.newBlockers.some((blocker) => OVERNIGHT_CATEGORIES.includes(blocker.category)))),
    [ChecklistItem.PLAN]:
      extraction.activities.some((activity) => activity.planned) ||
      (afternoon && extraction.tomorrowPlan.length > 0),
    [ChecklistItem.PEOPLE]:
      extraction.crew.length > 0 ||
      extraction.absences.length > 0 ||
      (afternoon && extraction.overtime.length > 0),
    [ChecklistItem.SUPPLIES]:
      extraction.newBlockers.some(
        (blocker) => pointOfBlocker(blocker.category) === ChecklistItem.SUPPLIES,
      ) || notesSay(extraction.notes, NoteMarker.ARRIVED),
    [ChecklistItem.BLOCKERS]:
      extraction.newBlockers.some(
        (blocker) => pointOfBlocker(blocker.category) === ChecklistItem.BLOCKERS,
      ) ||
      extraction.closedBlockerIds.length > 0 ||
      extraction.safetyTopic !== null ||
      notesSay(extraction.notes, NoteMarker.SAFETY),
  }
}

/** What each point of the safety report holds, as the data proves it. */
function safetyProofs(extraction: Extraction): Record<SafetyPoint, boolean> {
  const observed = (point: SafetyPoint) =>
    (extraction.safetyObservations ?? []).some(
      (observation) => pointOfObservation(observation.kind) === point,
    )

  return {
    [SafetyPoint.TALK]: extraction.safetyTopic !== null || (extraction.talkAttendees ?? null) !== null,
    [SafetyPoint.PROTECTION]: observed(SafetyPoint.PROTECTION),
    [SafetyPoint.HAZARDS]: observed(SafetyPoint.HAZARDS),
    [SafetyPoint.INCIDENTS]: notesSay(extraction.notes, NoteMarker.SAFETY),
    [SafetyPoint.PENDING]:
      extraction.newBlockers.some((blocker) => blocker.category === VarianceReason.SAFETY_WORK) ||
      extraction.closedBlockerIds.length > 0,
  }
}

/** What each point of the store report holds, as the data proves it. */
function storeProofs(extraction: Extraction): Record<StorePoint, boolean> {
  return {
    [StorePoint.MOVEMENTS]: notesSay(extraction.notes, NoteMarker.MOVED),
    [StorePoint.RUNNING_LOW]: notesSay(extraction.notes, NoteMarker.RUNNING_LOW),
    [StorePoint.EXPECTED]: notesSay(extraction.notes, NoteMarker.EXPECTED),
    [StorePoint.ISSUES]: extraction.newBlockers.length > 0,
  }
}

const PROOFS: Record<
  ReportType,
  (extraction: Extraction, moment: ReportMoment) => Partial<Record<ReportPoint, boolean>>
> = {
  [ReportType.SITE]: siteProofs,
  [ReportType.SAFETY]: safetyProofs,
  [ReportType.STORE]: storeProofs,
}

/**
 * The points of the report's list covered: what Claude marked, plus what the
 * data proves. The data only adds, never takes away; a point of another list
 * is never one of these.
 */
export function coverageOf(
  claimed: readonly ReportPoint[],
  extraction: Extraction,
  moment: ReportMoment,
  type: ReportType,
): { covered: ReportPoint[]; missing: ReportPoint[] } {
  const proven = PROOFS[type](extraction, moment)
  const isCovered = (item: ReportPoint) => claimed.includes(item) || proven[item] === true
  const list = checklistFor(type)

  return {
    covered: list.filter(isCovered),
    missing: list.filter((item) => !isCovered(item)),
  }
}

function nothingReviewed(status: ReviewStatus): ReviewOutcome {
  return {
    status,
    covered: [],
    missing: [],
    inaudible: false,
    prompt: null,
    summary: [],
    plan: [],
    tomorrowPlan: [],
    unusablePhotoIds: [],
  }
}

/**
 * The answer to a review. A recording with nothing in it — or nothing Claude
 * heard as being about the work — misses every point of its list; so does one
 * whose last note came out silent, though what the earlier ones said still
 * counts. A review Claude could not do blocks nothing and marks nothing.
 */
export function buildReviewOutcome(args: {
  reply: ExtractionReply | null
  transcripts: string[]
  residentText: string | null
  moment: ReportMoment
  type: ReportType
}): ReviewOutcome {
  const { reply } = args

  if (isInaudible(args.transcripts, args.residentText) || reply?.noReport) {
    return {
      ...nothingReviewed(ReviewStatus.REVIEWED),
      inaudible: true,
      missing: [...checklistFor(args.type)],
      prompt: INAUDIBLE_PROMPT,
    }
  }
  if (!reply) return nothingReviewed(ReviewStatus.UNAVAILABLE)

  const coverage = coverageOf(reply.covered, reply.extraction, args.moment, args.type)
  const inaudible = lastNoteInaudible(args.transcripts, args.residentText)
  return {
    ...nothingReviewed(ReviewStatus.REVIEWED),
    ...coverage,
    inaudible,
    prompt: inaudible ? INAUDIBLE_PROMPT : missingLine(coverage.missing, args.moment),
  }
}
