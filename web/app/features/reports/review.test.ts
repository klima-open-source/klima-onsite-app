import type { Extraction, ExtractionReply } from '~/features/reports/extraction'
import { describe, expect, it } from 'vitest'
import type { ReportPoint } from '~/features/reports/checklist'
import { CHECKLIST, ChecklistItem, SafetyPoint, StorePoint } from '~/features/reports/checklist'
import {
  buildReviewOutcome,
  coverageOf,
  isInaudible,
  ReviewStatus,
} from '~/features/reports/review'
import {
  ActivityStatus,
  ReportMoment,
  ReportType,
  SafetyObservationKind,
  VarianceReason,
  Weather,
} from '~/features/reports/types'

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

function reply(covered: ReportPoint[], fields: Partial<Extraction> = {}): ExtractionReply {
  return { extraction: extraction(fields), covered, noReport: false }
}

function review(
  replied: ExtractionReply | null,
  transcripts: string[] = SPOKEN,
  moment = ReportMoment.MIDDAY,
  type = ReportType.SITE,
) {
  return buildReviewOutcome({ reply: replied, transcripts, residentText: null, moment, type })
}

/** The site report's coverage: the resident's five points. */
function siteCoverage(claimed: ReportPoint[], data: Extraction, moment: ReportMoment) {
  return coverageOf(claimed, data, moment, ReportType.SITE)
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

describe('coverageOf (the site report)', () => {
  it('a planned activity proves the plan, a done one proves what was achieved', () => {
    const planned = siteCoverage([], extraction({ activities: [activity(ActivityStatus.PLANNED)] }), MIDDAY)
    expect(planned.covered).toEqual([ChecklistItem.PLAN])
    for (const status of [ActivityStatus.DONE, ActivityStatus.PARTIAL, ActivityStatus.NOT_DONE]) {
      const done = siteCoverage([], extraction({ activities: [activity(status)] }), MIDDAY)
      expect(done.covered).toEqual([ChecklistItem.DONE])
    }
    expect(
      siteCoverage([], extraction({ achievements: ['Terminamos antes'] }), MIDDAY).covered,
    ).toEqual([ChecklistItem.DONE])
  })

  it('a materials blocker proves supplies, another blocker proves blockers', () => {
    for (const category of [VarianceReason.MATERIALS, VarianceReason.EQUIPMENT]) {
      const covered = siteCoverage([], extraction({ newBlockers: [blocker(category)] }), MIDDAY).covered
      expect(covered).toEqual([ChecklistItem.SUPPLIES])
    }
    const other = siteCoverage(
      [],
      extraction({ newBlockers: [blocker(VarianceReason.PERMITS)] }),
      MIDDAY,
    ).covered
    expect(other).toEqual([ChecklistItem.BLOCKERS])
    expect(
      siteCoverage([], extraction({ closedBlockerIds: ['x'] }), MIDDAY).covered,
    ).toEqual([ChecklistItem.BLOCKERS])
  })

  it('people are proven by a headcount or an absence, overtime only in the afternoon', () => {
    const crew = { crew: [{ company: 'Solé', role: 'Oficiales', count: 4 }] }
    const absences = { absences: [{ company: 'Solé', who: 'oficial', count: 1, reason: null }] }
    const overtime = {
      overtime: [{ company: 'Solé', who: 'oficiales', people: 2, hours: 1, reason: null }],
    }
    expect(siteCoverage([], extraction(crew), MIDDAY).covered).toEqual([ChecklistItem.PEOPLE])
    expect(siteCoverage([], extraction(absences), MIDDAY).covered).toEqual([ChecklistItem.PEOPLE])
    expect(siteCoverage([], extraction(overtime), ReportMoment.MORNING).covered).toEqual([])
    expect(siteCoverage([], extraction(overtime), ReportMoment.AFTERNOON).covered).toEqual([
      ChecklistItem.PEOPLE,
    ])
  })

  it('the morning counts the weather and the night\'s damage as how the site was found', () => {
    const weather = extraction({ weather: Weather.RAIN })
    expect(siteCoverage([], weather, ReportMoment.MORNING).covered).toEqual([ChecklistItem.DONE])
    expect(siteCoverage([], weather, MIDDAY).covered).toEqual([])
    const damage = extraction({ newBlockers: [blocker(VarianceReason.LAND)] })
    expect(siteCoverage([], damage, ReportMoment.MORNING).covered).toEqual([
      ChecklistItem.DONE,
      ChecklistItem.BLOCKERS,
    ])
  })

  it('tomorrow\'s plan proves the plan in the afternoon; the safety talk and notes prove blockers', () => {
    const tomorrow = extraction({ tomorrowPlan: ['Hincado bloque 3'] })
    expect(siteCoverage([], tomorrow, ReportMoment.AFTERNOON).covered).toEqual([ChecklistItem.PLAN])
    expect(siteCoverage([], tomorrow, MIDDAY).covered).toEqual([])
    expect(
      siteCoverage([], extraction({ safetyTopic: 'alturas' }), ReportMoment.MORNING).covered,
    ).toEqual([ChecklistItem.BLOCKERS])
    expect(
      siteCoverage([], extraction({ notes: 'Seguridad: casi accidente con la retro' }), MIDDAY)
        .covered,
    ).toEqual([ChecklistItem.BLOCKERS])
    // Not at the start: the notes may say other things first.
    expect(
      siteCoverage(
        [],
        extraction({ notes: 'Llovió desde las 9. Seguridad: casi accidente con la retro' }),
        MIDDAY,
      ).covered,
    ).toEqual([ChecklistItem.BLOCKERS])
  })

  it('a marker proves its point only where a note starts, not inside another sentence', () => {
    const covered = (notes: string) => siteCoverage([], extraction({ notes }), MIDDAY).covered
    expect(covered('Llovió. Llegó: 2 contenedores')).toEqual([ChecklistItem.SUPPLIES])
    expect(covered('Llovió; Llegó: 2 contenedores')).toEqual([ChecklistItem.SUPPLIES])
    expect(covered('La interventoría llegó: a las 9')).toEqual([])
    expect(covered('Dijeron que la seguridad: bien')).toEqual([])
  })

  it('what arrived, said in the notes, proves supplies', () => {
    expect(
      siteCoverage([], extraction({ notes: 'Llegó: 2 contenedores de módulos' }), MIDDAY).covered,
    ).toEqual([ChecklistItem.SUPPLIES])
    expect(
      siteCoverage([], extraction({ notes: 'Llegó la interventoría.' }), MIDDAY).covered,
    ).toEqual([])
  })

  it('saying nothing is missing covers the point, and the data never removes what Claude claimed', () => {
    expect(
      siteCoverage([ChecklistItem.BLOCKERS, ChecklistItem.SUPPLIES], extraction(), MIDDAY).covered,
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

describe('the safety and store reports: their own points, proven by their own data', () => {
  const MORNING = ReportMoment.MORNING
  const AFTERNOON = ReportMoment.AFTERNOON

  function observation(kind: SafetyObservationKind) {
    return { kind, description: 'zanja de media tensión sin señalizar', area: 'bloque 3' }
  }

  it('an SST report covered 3 of 5: the review marks them, and names the two missing in a sentence', () => {
    const outcome = review(
      reply([SafetyPoint.TALK, SafetyPoint.HAZARDS, SafetyPoint.INCIDENTS]),
      SPOKEN,
      MORNING,
      ReportType.SAFETY,
    )

    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(outcome.covered).toEqual([SafetyPoint.TALK, SafetyPoint.HAZARDS, SafetyPoint.INCIDENTS])
    expect(outcome.missing).toEqual([SafetyPoint.PROTECTION, SafetyPoint.PENDING])
    expect(outcome.prompt).toBe('Te faltó contar 2 cosas. Graba otro audio o envía así.')
  })

  it('an inaudible recording misses the report\'s own points, and nothing of the resident\'s', () => {
    expect(review(null, ['eh'], MORNING, ReportType.SAFETY).missing).toEqual([
      SafetyPoint.TALK,
      SafetyPoint.PROTECTION,
      SafetyPoint.HAZARDS,
      SafetyPoint.INCIDENTS,
      SafetyPoint.PENDING,
    ])
    expect(review(null, ['eh'], AFTERNOON, ReportType.STORE).missing).toEqual([
      StorePoint.MOVEMENTS,
      StorePoint.RUNNING_LOW,
      StorePoint.EXPECTED,
      StorePoint.ISSUES,
    ])
  })

  it('a point of another list that Claude names is never a mark of this report', () => {
    expect(
      coverageOf([ChecklistItem.DONE, SafetyPoint.TALK, StorePoint.ISSUES], extraction(), MORNING, ReportType.SAFETY)
        .covered,
    ).toEqual([SafetyPoint.TALK])
    expect(siteCoverage([SafetyPoint.TALK], extraction(), MORNING).covered).toEqual([])
  })

  it('the talk is proven by its topic or by how many attended', () => {
    const covered = (data: Partial<Extraction>) =>
      coverageOf([], extraction(data), MORNING, ReportType.SAFETY).covered
    expect(covered({ safetyTopic: 'Trabajo en alturas' })).toEqual([SafetyPoint.TALK])
    expect(covered({ talkAttendees: 22 })).toEqual([SafetyPoint.TALK])
    expect(covered({ talkAttendees: null })).toEqual([])
  })

  it('protection and permits by what is missing of them; hazards by an unsafe condition or act', () => {
    const covered = (kind: SafetyObservationKind) =>
      coverageOf([], extraction({ safetyObservations: [observation(kind)] }), MORNING, ReportType.SAFETY).covered
    expect(covered(SafetyObservationKind.MISSING_PPE)).toEqual([SafetyPoint.PROTECTION])
    expect(covered(SafetyObservationKind.MISSING_PERMIT)).toEqual([SafetyPoint.PROTECTION])
    expect(covered(SafetyObservationKind.UNSAFE_CONDITION)).toEqual([SafetyPoint.HAZARDS])
    expect(covered(SafetyObservationKind.UNSAFE_ACT)).toEqual([SafetyPoint.HAZARDS])
  })

  it('incidents by a note that starts with «Seguridad:»; pending items by one to correct, or one corrected', () => {
    const covered = (data: Partial<Extraction>) =>
      coverageOf([], extraction(data), AFTERNOON, ReportType.SAFETY).covered
    expect(covered({ notes: 'Seguridad: casi accidente con la retro.' })).toEqual([SafetyPoint.INCIDENTS])
    // A quiet day said in so many words proves the point too, without being an incident.
    expect(covered({ notes: 'Sin incidentes.' })).toEqual([SafetyPoint.INCIDENTS])
    expect(covered({ notes: 'Charla dada. Sin incidentes; todo en orden.' })).toEqual([SafetyPoint.INCIDENTS])
    expect(covered({ notes: 'Hubo dos días sin incidentes en la semana' })).toEqual([])
    expect(covered({ newBlockers: [blocker(VarianceReason.SAFETY_WORK)] })).toEqual([SafetyPoint.PENDING])
    expect(covered({ closedBlockerIds: ['x'] })).toEqual([SafetyPoint.PENDING])
    expect(covered({ newBlockers: [blocker(VarianceReason.MATERIALS)] })).toEqual([])
  })

  it('the store\'s points by the markers of its notes, and what does not add up by a blocker', () => {
    const covered = (data: Partial<Extraction>) =>
      coverageOf([], extraction(data), AFTERNOON, ReportType.STORE).covered
    expect(covered({ notes: 'Movimiento: salieron 3 rollos de cable sin registrar.' })).toEqual([StorePoint.MOVEMENTS])
    expect(covered({ notes: 'Por agotarse: tornillería M8. Llega: módulos el jueves.' })).toEqual([
      StorePoint.RUNNING_LOW,
      StorePoint.EXPECTED,
    ])
    expect(covered({ notes: 'Llegó: 2 contenedores' })).toEqual([])
    expect(covered({ newBlockers: [blocker(VarianceReason.SECURITY)] })).toEqual([StorePoint.ISSUES])
  })

  it('names the store\'s one missing point', () => {
    const outcome = review(
      reply([StorePoint.MOVEMENTS, StorePoint.EXPECTED, StorePoint.ISSUES]),
      SPOKEN,
      AFTERNOON,
      ReportType.STORE,
    )
    expect(outcome.missing).toEqual([StorePoint.RUNNING_LOW])
    expect(outcome.prompt).toBe('Te faltó contar qué está por agotarse.')
  })
})
