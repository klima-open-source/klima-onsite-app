import type { Extraction, ExtractionReply } from '~/features/reports/extraction'
import { describe, expect, it } from 'vitest'
import { CHECKLIST, ChecklistItem } from '~/features/reports/checklist'
import {
  buildReviewOutcome,
  coverageOf,
  isInaudible,
  ReviewStatus,
} from '~/features/reports/review'
import { ActivityStatus, ReportMoment, VarianceReason, Weather } from '~/features/reports/types'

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
    tomorrowPlan: [],
    weather: null,
    safetyTopic: null,
    ...fields,
  }
}

function reply(covered: ChecklistItem[], fields: Partial<Extraction> = {}): ExtractionReply {
  return { extraction: extraction(fields), covered, noReport: false }
}

function review(
  replied: ExtractionReply | null,
  transcripts: string[] = SPOKEN,
  moment = ReportMoment.MIDDAY,
) {
  return buildReviewOutcome({ reply: replied, transcripts, residentText: null, moment })
}

describe('buildReviewOutcome', () => {
  it('marks each point said or missing, and says nothing else', () => {
    // Besides the marks, only the keys the cached old app reads.
    const outcome = review(reply([ChecklistItem.DONE, ChecklistItem.SUPPLIES]))

    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(outcome.covered).toEqual([ChecklistItem.DONE, ChecklistItem.SUPPLIES])
    expect(outcome.missing).toEqual([
      ChecklistItem.PLAN,
      ChecklistItem.PEOPLE,
      ChecklistItem.BLOCKERS,
    ])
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

    expect(outcome.covered).toEqual([ChecklistItem.DONE])
    expect(outcome.missing).toEqual([
      ChecklistItem.PLAN,
      ChecklistItem.PEOPLE,
      ChecklistItem.SUPPLIES,
      ChecklistItem.BLOCKERS,
    ])
  })

  it('an inaudible recording misses all five', () => {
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
    const outcome = review(reply([ChecklistItem.DONE], { achievements: ['Terminamos antes'] }))

    // Complete: nothing to say, which is what that app reads as «no falta nada».
    expect(outcome.missing).toEqual([
      ChecklistItem.PLAN,
      ChecklistItem.PEOPLE,
      ChecklistItem.SUPPLIES,
      ChecklistItem.BLOCKERS,
    ])
    expect(outcome.summary).toEqual([])
    expect(outcome.plan).toEqual([])
    expect(outcome.tomorrowPlan).toEqual([])
    expect(outcome.unusablePhotoIds).toEqual([])
    expect(outcome.prompt).toBe('Te faltó contar 4 cosas. Graba otro audio o envía así.')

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

const MIDDAY = ReportMoment.MIDDAY

function activity(status: ActivityStatus) {
  return {
    description: 'Hincado MG2',
    company: 'Solé',
    status,
    planned: status === ActivityStatus.PLANNED,
    progressPct: null,
    varianceReason: null,
  }
}

function blocker(category: VarianceReason) {
  return {
    id: '0b9f3c1d-7e2a-4c5b-8d6e-1f2a3b4c5d6e',
    description: 'falta el tracker',
    category,
    owner: null,
    dueDate: null,
  }
}

describe('coverageOf', () => {
  it('a planned activity proves the plan, a done one proves what was achieved', () => {
    const planned = coverageOf([], extraction({ activities: [activity(ActivityStatus.PLANNED)] }), MIDDAY)
    expect(planned.covered).toEqual([ChecklistItem.PLAN])
    for (const status of [ActivityStatus.DONE, ActivityStatus.PARTIAL, ActivityStatus.NOT_DONE]) {
      const done = coverageOf([], extraction({ activities: [activity(status)] }), MIDDAY)
      expect(done.covered).toEqual([ChecklistItem.DONE])
    }
    expect(
      coverageOf([], extraction({ achievements: ['Terminamos antes'] }), MIDDAY).covered,
    ).toEqual([ChecklistItem.DONE])
  })

  it('a materials blocker proves supplies, another blocker proves blockers', () => {
    for (const category of [VarianceReason.MATERIALS, VarianceReason.EQUIPMENT]) {
      const covered = coverageOf([], extraction({ newBlockers: [blocker(category)] }), MIDDAY).covered
      expect(covered).toEqual([ChecklistItem.SUPPLIES])
    }
    const other = coverageOf(
      [],
      extraction({ newBlockers: [blocker(VarianceReason.PERMITS)] }),
      MIDDAY,
    ).covered
    expect(other).toEqual([ChecklistItem.BLOCKERS])
    expect(
      coverageOf([], extraction({ closedBlockerIds: ['x'] }), MIDDAY).covered,
    ).toEqual([ChecklistItem.BLOCKERS])
  })

  it('people are proven by a headcount or an absence, overtime only in the afternoon', () => {
    const crew = { crew: [{ company: 'Solé', role: 'Oficiales', count: 4 }] }
    const absences = { absences: [{ company: 'Solé', who: 'oficial', count: 1, reason: null }] }
    const overtime = {
      overtime: [{ company: 'Solé', who: 'oficiales', people: 2, hours: 1, reason: null }],
    }
    expect(coverageOf([], extraction(crew), MIDDAY).covered).toEqual([ChecklistItem.PEOPLE])
    expect(coverageOf([], extraction(absences), MIDDAY).covered).toEqual([ChecklistItem.PEOPLE])
    expect(coverageOf([], extraction(overtime), ReportMoment.MORNING).covered).toEqual([])
    expect(coverageOf([], extraction(overtime), ReportMoment.AFTERNOON).covered).toEqual([
      ChecklistItem.PEOPLE,
    ])
  })

  it('the morning counts the weather and the night\'s damage as how the site was found', () => {
    const weather = extraction({ weather: Weather.RAIN })
    expect(coverageOf([], weather, ReportMoment.MORNING).covered).toEqual([ChecklistItem.DONE])
    expect(coverageOf([], weather, MIDDAY).covered).toEqual([])
    const damage = extraction({ newBlockers: [blocker(VarianceReason.LAND)] })
    expect(coverageOf([], damage, ReportMoment.MORNING).covered).toEqual([
      ChecklistItem.DONE,
      ChecklistItem.BLOCKERS,
    ])
  })

  it('tomorrow\'s plan proves the plan in the afternoon; the safety talk and notes prove blockers', () => {
    const tomorrow = extraction({ tomorrowPlan: ['Hincado bloque 3'] })
    expect(coverageOf([], tomorrow, ReportMoment.AFTERNOON).covered).toEqual([ChecklistItem.PLAN])
    expect(coverageOf([], tomorrow, MIDDAY).covered).toEqual([])
    expect(
      coverageOf([], extraction({ safetyTopic: 'alturas' }), ReportMoment.MORNING).covered,
    ).toEqual([ChecklistItem.BLOCKERS])
    expect(
      coverageOf([], extraction({ notes: 'Seguridad: casi accidente con la retro' }), MIDDAY)
        .covered,
    ).toEqual([ChecklistItem.BLOCKERS])
    // Not at the start: the notes may say other things first.
    expect(
      coverageOf(
        [],
        extraction({ notes: 'Llovió desde las 9. Seguridad: casi accidente con la retro' }),
        MIDDAY,
      ).covered,
    ).toEqual([ChecklistItem.BLOCKERS])
  })

  it('a marker proves its point only where a note starts, not inside another sentence', () => {
    const covered = (notes: string) => coverageOf([], extraction({ notes }), MIDDAY).covered
    expect(covered('Llovió. Llegó: 2 contenedores')).toEqual([ChecklistItem.SUPPLIES])
    expect(covered('Llovió; Llegó: 2 contenedores')).toEqual([ChecklistItem.SUPPLIES])
    expect(covered('La interventoría llegó: a las 9')).toEqual([])
    expect(covered('Dijeron que la seguridad: bien')).toEqual([])
  })

  it('what arrived, said in the notes, proves supplies', () => {
    expect(
      coverageOf([], extraction({ notes: 'Llegó: 2 contenedores de módulos' }), MIDDAY).covered,
    ).toEqual([ChecklistItem.SUPPLIES])
    expect(
      coverageOf([], extraction({ notes: 'Llegó la interventoría.' }), MIDDAY).covered,
    ).toEqual([])
  })

  it('saying nothing is missing covers the point, and the data never removes what Claude claimed', () => {
    expect(
      coverageOf([ChecklistItem.BLOCKERS, ChecklistItem.SUPPLIES], extraction(), MIDDAY).covered,
    ).toEqual([ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS])
  })
})

describe('the legacy prompt', () => {
  it('names the one missing point, by the moment', () => {
    const outcome = review(
      reply([ChecklistItem.DONE, ChecklistItem.PEOPLE, ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS]),
      SPOKEN,
      ReportMoment.AFTERNOON,
    )
    expect(outcome.missing).toEqual([ChecklistItem.PLAN])
    expect(outcome.prompt).toBe('Te faltó contar qué harán mañana.')
  })

  it('counts two missing points', () => {
    const outcome = review(reply([ChecklistItem.DONE, ChecklistItem.PLAN, ChecklistItem.PEOPLE]))
    expect(outcome.prompt).toBe('Te faltó contar 2 cosas. Graba otro audio o envía así.')
  })
})

describe('isInaudible', () => {
  it('takes typed text as heard, and a photo sent before speaking as nothing to hear yet', () => {
    expect(isInaudible(['eh'], 'Hoy hay 16 en obra')).toBe(false)
    expect(isInaudible([], null)).toBe(false)
    expect(isInaudible(['...', ' . '], null)).toBe(true)
  })
})
