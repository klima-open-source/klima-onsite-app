import { describe, expect, it } from 'vitest'
import { ReviewStatus } from '~/features/reports/review'
import type { VisitExtraction } from '~/features/visits/extraction'
import { EquipmentMove, FindingKind, VisitMotive, WorkState } from '~/features/visits/extraction'
import { VISIT_POINTS, VisitPoint } from '~/features/visits/points'
import type { VisitForReview } from '~/features/visits/types'
import { MediaKind } from '~/features/reports/types'
import { buildVisitReviewOutcome, hasNewSince, outcomeOfSavedReview, visitCoverageOf } from '~/features/visits/review'

const EMPTY: VisitExtraction = { motive: null, work: [], findings: [], equipment: [], people: [], notes: null }

describe('visitCoverageOf', () => {
  it('data proves a point Claude did not claim', () => {
    const extraction: VisitExtraction = {
      ...EMPTY,
      motive: { kind: VisitMotive.INSPECTION, text: 'Revisión' },
      work: [{ description: 'Limpió', state: WorkState.DONE }],
      findings: [{ kind: FindingKind.DAMAGE, description: 'Cerca caída', equipment: null }],
      equipment: [{ move: EquipmentMove.INSTALLED, description: 'Fusible', quantity: null, serial: null, destination: null }],
      people: [{ name: 'Pedro', company: null, role: null }],
    }

    expect(visitCoverageOf([], extraction)).toEqual({ covered: [...VISIT_POINTS], missing: [] })
  })

  it('what Claude claims with an empty list is covered, in the list\'s order, and the rest is missing', () => {
    expect(visitCoverageOf([VisitPoint.PEOPLE, VisitPoint.EQUIPMENT], EMPTY)).toEqual({
      covered: [VisitPoint.EQUIPMENT, VisitPoint.PEOPLE],
      missing: [VisitPoint.MOTIVE, VisitPoint.WORK, VisitPoint.FINDINGS],
    })
  })
})

describe('buildVisitReviewOutcome', () => {
  const reply = { extraction: EMPTY, claimed: [VisitPoint.MOTIVE] }

  it('an inaudible recording misses all five', () => {
    expect(buildVisitReviewOutcome({ reply: null, transcripts: ['...'], typedText: null })).toEqual({
      status: ReviewStatus.REVIEWED,
      covered: [],
      missing: [...VISIT_POINTS],
      inaudible: true,
    })
    // So does one Claude heard as nothing about the visit.
    expect(buildVisitReviewOutcome({ reply: 'sin_reporte', transcripts: ['Gracias por ver el video, hasta pronto'], typedText: null })).toMatchObject({
      inaudible: true,
      missing: [...VISIT_POINTS],
    })
  })

  it('typed words are not inaudible, whatever the recording says', () => {
    const outcome = buildVisitReviewOutcome({ reply, transcripts: ['...'], typedText: 'Cambié un fusible y revisé el inversor' })

    expect(outcome.inaudible).toBe(false)
    expect(outcome.covered).toEqual([VisitPoint.MOTIVE])
  })

  it('a review Claude could not do marks nothing and blocks nothing', () => {
    expect(buildVisitReviewOutcome({ reply: null, transcripts: ['Cambié el fusible del string cuatro'], typedText: null })).toEqual({
      status: ReviewStatus.UNAVAILABLE,
      covered: [],
      missing: [],
      inaudible: false,
    })
  })

  it('with nothing recorded yet, nothing is inaudible', () => {
    expect(buildVisitReviewOutcome({ reply: null, transcripts: [], typedText: null }).inaudible).toBe(false)
  })
})

describe('outcomeOfSavedReview', () => {
  it('answers the points the saved review covered, in the list\'s order, and the rest as missing', () => {
    expect(outcomeOfSavedReview({ covered: [VisitPoint.PEOPLE, VisitPoint.MOTIVE] })).toEqual({
      status: ReviewStatus.REVIEWED,
      covered: [VisitPoint.MOTIVE, VisitPoint.PEOPLE],
      missing: [VisitPoint.WORK, VisitPoint.FINDINGS, VisitPoint.EQUIPMENT],
      inaudible: false,
    })
  })
})

describe('hasNewSince', () => {
  const REVIEWED_AT = '2026-12-02T15:00:00.000Z'
  const base = {
    media: [
      {
        id: 'm', kind: MediaKind.AUDIO, storagePath: 'p', mime: 'audio/webm', contentSha256: 'a'.repeat(64), byteSize: 10,
        durationS: 5, capturedAt: '2026-12-02T14:00:00.000Z', receivedAt: '2026-12-02T14:01:00.000Z',
        transcript: 'hola', transcriptSavedAt: '2026-12-02T14:02:00.000Z', postedMessageId: null,
      },
    ],
    text: { id: 't', body: 'x', writtenAt: '2026-12-02T14:30:00.000Z', receivedAt: '2026-12-02T14:31:00.000Z' },
  } as unknown as VisitForReview

  it('is false when everything arrived before the review, true for a file, a transcript or a text after it', () => {
    expect(hasNewSince(base, REVIEWED_AT)).toBe(false)
    expect(hasNewSince({ ...base, media: [{ ...base.media[0]!, receivedAt: '2026-12-02T15:00:01.000Z' }] }, REVIEWED_AT)).toBe(true)
    expect(hasNewSince({ ...base, media: [{ ...base.media[0]!, transcriptSavedAt: '2026-12-02T15:05:00.000Z' }] }, REVIEWED_AT)).toBe(true)
    expect(hasNewSince({ ...base, text: { ...base.text!, receivedAt: '2026-12-02T15:10:00.000Z' } }, REVIEWED_AT)).toBe(true)
  })

  it('compares the server\'s times: a text the phone wrote before the review, and sent after it, is new', () => {
    const offline = { ...base.text!, writtenAt: '2026-12-02T14:00:00.000Z', receivedAt: '2026-12-02T16:00:00.000Z' }
    expect(hasNewSince({ ...base, text: offline }, REVIEWED_AT)).toBe(true)
  })

  it('nothing at all is not new', () => {
    expect(hasNewSince({ ...base, media: [], text: null, textsReceivedAt: null }, REVIEWED_AT)).toBe(false)
  })

  it('a text cleared after the review is new: no text is left, but the last one received counts', () => {
    const cleared = { ...base, media: [], text: null }
    expect(hasNewSince({ ...cleared, textsReceivedAt: '2026-12-02T15:20:00.000Z' }, REVIEWED_AT)).toBe(true)
    expect(hasNewSince({ ...cleared, textsReceivedAt: '2026-12-02T14:20:00.000Z' }, REVIEWED_AT)).toBe(false)
  })
})
