import type { Extraction, ExtractionReply } from '~/features/reports/extraction'
import { describe, expect, it } from 'vitest'
import { CHECKLIST, ChecklistItem } from '~/features/reports/checklist'
import {
  buildReviewOutcome,
  coverageOf,
  isInaudible,
  ReviewStatus,
} from '~/features/reports/review'
import { ActivityStatus, VarianceReason } from '~/features/reports/types'

const SPOKEN = ['Terminamos postes y zanjas, el hincado quedó al 70 porque se varó la máquina.']

function extraction(fields: Partial<Extraction> = {}): Extraction {
  return {
    activities: [],
    crew: [],
    absences: [],
    overtime: [],
    newBlockers: [],
    closedBlockerIds: [],
    achievements: [],
    notes: null,
    ...fields,
  }
}

function reply(covered: ChecklistItem[], fields: Partial<Extraction> = {}): ExtractionReply {
  return { extraction: extraction(fields), covered, noReport: false }
}

function review(replied: ExtractionReply | null, transcripts: string[] = SPOKEN) {
  return buildReviewOutcome({ reply: replied, transcripts, residentText: null })
}

describe('buildReviewOutcome', () => {
  it('marks each point said or missing, and says nothing else', () => {
    // Besides the marks, only the keys the cached old app reads.
    const outcome = review(reply([ChecklistItem.WORK, ChecklistItem.OVERTIME]))

    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(outcome.covered).toEqual([ChecklistItem.WORK, ChecklistItem.OVERTIME])
    expect(outcome.missing).toEqual([ChecklistItem.ISSUES, ChecklistItem.ATTENDANCE])
    expect(outcome.inaudible).toBe(false)
    expect(Object.keys(outcome).sort()).toEqual(
      [
        'covered',
        'inaudible',
        'missing',
        'plan',
        'prompt',
        'status',
        'summary',
        'tomorrowPlan',
        'unusablePhotoIds',
      ].sort(),
    )
  })

  it('data proves a point Claude did not claim', () => {
    const outcome = review(
      reply([], {
        activities: [
          {
            description: 'Hincado MG2',
            company: 'Solé',
            status: ActivityStatus.DONE,
            planned: false,
            progressPct: null,
            varianceReason: null,
          },
        ],
      }),
    )

    expect(outcome.covered).toEqual([ChecklistItem.WORK])
    expect(outcome.missing).toEqual([
      ChecklistItem.ISSUES,
      ChecklistItem.ATTENDANCE,
      ChecklistItem.OVERTIME,
    ])
  })

  it('an inaudible recording misses all four', () => {
    const outcome = review(null, ['eh'])

    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(outcome.inaudible).toBe(true)
    expect(outcome.covered).toEqual([])
    expect(outcome.missing).toEqual(CHECKLIST)
  })

  it('asks to repeat when Claude heard nothing about the work', () => {
    const outcome = review({ ...reply(CHECKLIST.slice()), noReport: true })

    expect(outcome.inaudible).toBe(true)
    expect(outcome.covered).toEqual([])
    expect(outcome.missing).toEqual(CHECKLIST)
  })

  it('a silent latest note is not heard, and what the earlier ones said still counts', () => {
    const outcome = review(reply(CHECKLIST.slice()), [...SPOKEN, ' . '])

    expect(outcome.inaudible).toBe(true)
    expect(outcome.covered).toEqual(CHECKLIST)
    expect(outcome.missing).toEqual([])
  })

  it('takes a short last note as said', () => {
    // The usual answer to a missing attendance: 12 letters, a report on its own.
    const outcome = review(reply(CHECKLIST.slice()), [...SPOKEN, 'No faltó nadie.'])

    expect(outcome.inaudible).toBe(false)
    expect(outcome.covered).toEqual(CHECKLIST)
  })

  it('keeps the keys the cached old app reads', () => {
    const outcome = review(reply([ChecklistItem.WORK], { achievements: ['Terminamos antes'] }))

    // Complete: nothing to say, which is what that app reads as «no falta nada».
    expect(outcome.missing).toEqual([ChecklistItem.ATTENDANCE, ChecklistItem.OVERTIME])
    expect(outcome.summary).toEqual([])
    expect(outcome.plan).toEqual([])
    expect(outcome.tomorrowPlan).toEqual([])
    expect(outcome.unusablePhotoIds).toEqual([])
    expect(outcome.prompt).toBe('Te faltó decir algo. Graba lo que falta o envía así.')

    expect(review(reply(CHECKLIST.slice())).prompt).toBeNull()
    expect(review(null, ['eh']).prompt).toBe('No te escuché bien. Acércate el teléfono y repítelo.')
    expect(review(reply(CHECKLIST.slice()), [...SPOKEN, ' . ']).prompt).toBe(
      'No te escuché bien. Acércate el teléfono y repítelo.',
    )
    expect(review(null).prompt).toBeNull()
  })

  it('a review that was not available covers and misses nothing', () => {
    const outcome = review(null)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(outcome.covered).toEqual([])
    expect(outcome.missing).toEqual([])
  })
})

describe('coverageOf', () => {
  it('lets each kind of data prove its point, in the list order', () => {
    const { covered, missing } = coverageOf(
      [],
      extraction({
        absences: [{ company: 'Solé', who: 'oficial', count: 1, reason: null }],
        overtime: [{ company: 'Solé', who: 'oficiales', people: 2, hours: 1, reason: null }],
        newBlockers: [
          {
            id: '0b9f3c1d-7e2a-4c5b-8d6e-1f2a3b4c5d6e',
            description: 'falta el tracker',
            category: VarianceReason.MATERIALS,
            owner: null,
            dueDate: null,
          },
        ],
      }),
    )

    expect(covered).toEqual([
      ChecklistItem.ISSUES,
      ChecklistItem.ATTENDANCE,
      ChecklistItem.OVERTIME,
    ])
    expect(missing).toEqual([ChecklistItem.WORK])
  })

  it('takes an achievement or a headcount as proof too, and never removes what Claude claimed', () => {
    expect(coverageOf([], extraction({ achievements: ['Terminamos antes'] })).covered).toEqual([
      ChecklistItem.ISSUES,
    ])
    expect(
      coverageOf([], extraction({ crew: [{ company: 'Solé', role: 'Oficiales', count: 4 }] }))
        .covered,
    ).toEqual([ChecklistItem.ATTENDANCE])
    expect(coverageOf([ChecklistItem.ATTENDANCE], extraction()).covered).toEqual([
      ChecklistItem.ATTENDANCE,
    ])
  })
})

describe('isInaudible', () => {
  it('takes typed text as heard, and a photo sent before speaking as nothing to hear yet', () => {
    expect(isInaudible(['eh'], 'Hoy hay 16 en obra')).toBe(false)
    expect(isInaudible([], null)).toBe(false)
    expect(isInaudible(['...', ' . '], null)).toBe(true)
  })
})
