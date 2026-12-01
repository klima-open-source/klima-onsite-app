import type { OutboxEntry } from '~/features/reports/outbox'
import { describe, expect, it } from 'vitest'
import { momentOf } from '~/features/reports/moments'
import { ABANDONED_AFTER_MINUTES, isReadyToPublish, SyncStage } from '~/features/reports/outbox'
import { MediaKind, ReportMoment } from '~/features/reports/types'
import { entryInProgress, newReport, sentToday, whenLine } from './today'

// What the screen reads from the reports kept on the phone. The promise: a
// report being recorded is picked up again, whatever the clock says, and a
// report left behind — on another project, or for half an hour — never is.

const TODAY = '2026-11-30'
/** Bogotá is UTC−5 all year: 6:52 a. m. there is 11:52 UTC. */
const at = (bogota: string, day = TODAY) => {
  const [hours, minutes] = bogota.split(':').map(Number)
  const date = new Date(`${day}T00:00:00.000Z`)
  date.setUTCHours(hours! + 5, minutes!)
  return date
}

/** The screen's clock in the list cases: 4:10 p. m., while the 4:00 report is still being recorded. */
const NOW = at('16:10')

function entry(id: string, capturedAt: Date, overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    ownerId: 'ana',
    media: [{ id: `${id}-audio`, kind: MediaKind.AUDIO, mime: 'audio/webm', uploaded: true }],
    stage: SyncStage.DONE,
    lastError: null,
    capturing: false,
    lastCaptureAt: capturedAt.toISOString(),
    submission: {
      id,
      projectId: 'magangue',
      reportDate: TODAY,
      capturedAt: capturedAt.toISOString(),
      weather: null,
      safetyTopic: null,
      onTrack: null,
      varianceReason: null,
      notes: null,
      tomorrowPlan: [],
      location: null,
      crew: [],
      activities: [],
      newBlockers: [],
      closedBlockerIds: [],
    },
    ...overrides,
  }
}

function onProject(report: OutboxEntry, projectId: string): OutboxEntry {
  return { ...report, submission: { ...report.submission, projectId } }
}

/** A report still being recorded, last added to at `lastCapture`. */
function recording(id: string, capturedAt: Date, lastCapture = capturedAt): OutboxEntry {
  return entry(id, capturedAt, {
    stage: SyncStage.SAVED,
    capturing: true,
    lastCaptureAt: lastCapture.toISOString(),
  })
}

describe('entryInProgress', () => {
  it('a report started at 10:58 is still the one in progress at 11:03', () => {
    const started = recording('r1', at('10:58'))

    const found = entryInProgress([started], 'magangue', at('11:03'))

    expect(found).toBe(started)
    // It stays the morning's report: the moment is its first capture's.
    expect(momentOf(found!.submission.capturedAt)).toBe(ReportMoment.MORNING)
  })

  it('a report left half-way on the previous project is sent, never continued', () => {
    const left = onProject(recording('old', at('9:00')), 'giron')

    expect(entryInProgress([left], 'magangue', at('9:05'))).toBeUndefined()
    // Nobody adds to it again, so it goes out on its own once it counts as left.
    const halfHourLater = new Date(at('9:00').getTime() + ABANDONED_AFTER_MINUTES * 60_000)
    expect(isReadyToPublish(left, halfHourLater)).toBe(true)
  })

  it('a report abandoned for half an hour is not picked up again', () => {
    const left = recording('r1', at('7:00'), at('7:30'))
    const almost = new Date(at('7:30').getTime() + (ABANDONED_AFTER_MINUTES - 1) * 60_000)
    const gone = new Date(at('7:30').getTime() + ABANDONED_AFTER_MINUTES * 60_000)

    expect(entryInProgress([left], 'magangue', almost)).toBe(left)
    // The next capture opens a new report.
    expect(entryInProgress([left], 'magangue', gone)).toBeUndefined()
  })

  it('picks up neither a finished report nor one the server refused', () => {
    const finished = entry('done', at('7:00'))
    const refused = { ...recording('no', at('7:10')), stage: SyncStage.REJECTED }

    expect(entryInProgress([finished, refused], 'magangue', at('7:15'))).toBeUndefined()
  })

  it('keeps a report recorded across midnight: no day filters it out', () => {
    const late = recording('late', at('23:50', '2026-11-29'))

    expect(entryInProgress([late], 'magangue', at('0:05'))).toBe(late)
  })
})

describe('sentToday', () => {
  it("lists today's finished reports with their moment, oldest first", () => {
    const entries = [
      entry('tarde', at('17:10')),
      entry('manana', at('6:52')),
      entry('mediodia', at('13:40')),
      // Yesterday at 11:50 p. m. is already the 30th in UTC: still yesterday's.
      entry('ayer', at('23:50', '2026-11-29')),
      onProject(entry('otra', at('8:00')), 'giron'),
      recording('grabando', at('16:00')),
    ]

    expect(sentToday(entries, 'magangue', TODAY, NOW)).toEqual([
      {
        id: 'manana',
        capturedAt: at('6:52').toISOString(),
        moment: ReportMoment.MORNING,
        waiting: false,
      },
      {
        id: 'mediodia',
        capturedAt: at('13:40').toISOString(),
        moment: ReportMoment.MIDDAY,
        waiting: false,
      },
      {
        id: 'tarde',
        capturedAt: at('17:10').toISOString(),
        moment: ReportMoment.AFTERNOON,
        waiting: false,
      },
    ])
  })

  it('several reports in one moment are all listed', () => {
    const entries = [entry('segundo', at('10:15')), entry('primero', at('6:52'))]

    expect(
      sentToday(entries, 'magangue', TODAY, NOW).map(({ id, moment }) => [id, moment]),
    ).toEqual([
      ['primero', ReportMoment.MORNING],
      ['segundo', ReportMoment.MORNING],
    ])
  })

  it('leaves out a report the server refused', () => {
    const refused = { ...entry('no', at('7:00')), stage: SyncStage.REJECTED }

    expect(sentToday([refused], 'magangue', TODAY, NOW)).toEqual([])
  })

  it('a report left half an hour without signal is listed as waiting', () => {
    // Nobody tapped ENVIAR and there is no signal to post it: it is finished all the same.
    const left = { ...recording('quieto', at('7:00')), stage: SyncStage.PENDING }
    const halfHour = new Date(at('7:00').getTime() + ABANDONED_AFTER_MINUTES * 60_000)
    const almost = new Date(halfHour.getTime() - 60_000)

    expect(sentToday([left], 'magangue', TODAY, almost)).toEqual([])
    expect(sentToday([left], 'magangue', TODAY, halfHour)).toEqual([
      {
        id: 'quieto',
        capturedAt: at('7:00').toISOString(),
        moment: ReportMoment.MORNING,
        waiting: true,
      },
    ])
    expect(whenLine(halfHour, sentToday([left], 'magangue', TODAY, halfHour))).toBe(
      'Hoy llevas 1 reporte · último 7:00 a. m.',
    )
  })

  it('lists a report waiting for signal, marked as waiting', () => {
    const waiting = { ...entry('espera', at('7:00')), stage: SyncStage.PENDING }

    expect(sentToday([waiting], 'magangue', TODAY, NOW)).toEqual([
      {
        id: 'espera',
        capturedAt: at('7:00').toISOString(),
        moment: ReportMoment.MORNING,
        waiting: true,
      },
    ])
  })
})

describe('newReport', () => {
  it('a recording started at 10:58 and stopped at 11:01 is a morning report', () => {
    // The report is saved when the recording stops; it is filed by when it began.
    const report = newReport('magangue', null, at('10:58'))

    expect(report.capturedAt).toBe(at('10:58').toISOString())
    expect(momentOf(report.capturedAt)).toBe(ReportMoment.MORNING)
    expect(report.reportDate).toBe(TODAY)
    expect(report.projectId).toBe('magangue')
    expect('kind' in report).toBe(false)
  })

  it('takes the day from when the first capture began, across midnight too', () => {
    expect(newReport('magangue', null, at('23:58', '2026-11-29')).reportDate).toBe('2026-11-29')
  })
})

describe('whenLine', () => {
  it('names the day and the report of the moment, before any report today', () => {
    expect(whenLine(at('6:00'), [])).toBe('Lunes 30 de noviembre · reporte de la mañana')
    expect(whenLine(at('11:00'), [])).toBe('Lunes 30 de noviembre · reporte del mediodía')
    expect(whenLine(at('15:00'), [])).toBe('Lunes 30 de noviembre · reporte de la tarde')
  })

  it('counts the reports of today and gives the time of the last one', () => {
    const [first, second] = sentToday(
      [entry('a', at('6:52')), entry('b', at('10:15'))],
      'magangue',
      TODAY,
      NOW,
    )

    expect(whenLine(at('12:00'), [first!])).toBe('Hoy llevas 1 reporte · último 6:52 a. m.')
    expect(whenLine(at('12:00'), [first!, second!])).toBe(
      'Hoy llevas 2 reportes · último 10:15 a. m.',
    )
  })
})
