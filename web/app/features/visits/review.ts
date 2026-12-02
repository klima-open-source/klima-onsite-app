/**
 * What the technician sees after each capture: which of the five points are covered and which
 * are missing. Nothing else — the review marks, it does not write sentences, and it never holds
 * a visit back.
 *
 * Claude says what it heard covered; the data has the last word only to add: a list that has
 * rows proves its point, so the same report always gets the same marks. Pure: the server
 * builds it, the phone shows it.
 */
import type { VisitExtraction } from '~/features/visits/extraction'
import type { VisitForReview, VisitReviewRecord } from '~/features/visits/types'
import { isInaudible, ReviewStatus } from '~/features/reports/review'
import { VISIT_POINTS, VisitPoint } from '~/features/visits/points'

export interface VisitReviewOutcome {
  status: ReviewStatus
  /** Points of the list, in the list's order. */
  covered: VisitPoint[]
  missing: VisitPoint[]
  /** The recording was empty or close to it; with nothing heard, nothing was reviewed. */
  inaudible: boolean
}

/**
 * The points covered: what Claude marked, plus what the data proves. The data only adds, never
 * takes away. «No saqué nada» is a point covered with an empty list: Claude marks it.
 */
export function visitCoverageOf(
  claimed: readonly VisitPoint[],
  extraction: VisitExtraction,
): { covered: VisitPoint[]; missing: VisitPoint[] } {
  const proven: Record<VisitPoint, boolean> = {
    [VisitPoint.MOTIVE]: extraction.motive !== null,
    [VisitPoint.WORK]: extraction.work.length > 0,
    [VisitPoint.FINDINGS]: extraction.findings.length > 0,
    [VisitPoint.EQUIPMENT]: extraction.equipment.length > 0,
    [VisitPoint.PEOPLE]: extraction.people.length > 0,
  }
  const isCovered = (point: VisitPoint) => claimed.includes(point) || proven[point]

  return {
    covered: VISIT_POINTS.filter(isCovered),
    missing: VISIT_POINTS.filter((point) => !isCovered(point)),
  }
}

/** The answer when nothing was reviewed, so nothing is marked. */
export function unreviewedVisit(status: ReviewStatus): VisitReviewOutcome {
  return { status, covered: [], missing: [], inaudible: false }
}

/**
 * The answer to a review. A recording with nothing in it — or nothing Claude heard as being
 * about the visit — misses all five points. A review Claude could not do blocks nothing and
 * marks nothing.
 */
export function buildVisitReviewOutcome(args: {
  reply: { extraction: VisitExtraction; claimed: readonly VisitPoint[] } | 'sin_reporte' | null
  transcripts: string[]
  typedText: string | null
}): VisitReviewOutcome {
  const { reply } = args

  if (isInaudible(args.transcripts, args.typedText) || reply === 'sin_reporte') {
    return { status: ReviewStatus.REVIEWED, covered: [], missing: [...VISIT_POINTS], inaudible: true }
  }
  if (reply === null) return unreviewedVisit(ReviewStatus.UNAVAILABLE)

  return {
    status: ReviewStatus.REVIEWED,
    ...visitCoverageOf(reply.claimed, reply.extraction),
    inaudible: false,
  }
}

/** The answer for a review that was already saved: the points it covered, and the rest missing. */
export function outcomeOfSavedReview(review: Pick<VisitReviewRecord, 'covered'>): VisitReviewOutcome {
  return {
    status: ReviewStatus.REVIEWED,
    covered: VISIT_POINTS.filter((point) => review.covered.includes(point)),
    missing: VISIT_POINTS.filter((point) => !review.covered.includes(point)),
    inaudible: false,
  }
}

/**
 * Whether something reached the server after `since` (a review's time): a file, a transcript or a
 * text. By the server's own clock all of them (`receivedAt`, `savedAt`), never the phone's: a text
 * typed offline before a review, and sent after it, is new.
 */
export function hasNewSince(visit: VisitForReview, since: string): boolean {
  const limit = new Date(since).getTime()
  const later = (time: string | null) => time !== null && new Date(time).getTime() > limit
  return (
    later(visit.text?.receivedAt ?? null) ||
    // A text cleared after the review has no text left to carry its time: this is the time of the last one.
    later(visit.textsReceivedAt) ||
    visit.media.some((item) => later(item.receivedAt) || later(item.transcriptSavedAt))
  )
}
