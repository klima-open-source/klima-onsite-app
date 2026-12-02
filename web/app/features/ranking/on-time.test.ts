import type { AssignedSpan, MonthReport } from '~/features/ranking/types'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hangsOnTranscripts, monthOnTime, wasHeard } from '~/features/ranking/on-time'
import { ReportMoment, ReportType } from '~/features/reports/types'

const { MORNING, MIDDAY, AFTERNOON } = ReportMoment
const { SITE, SAFETY, STORE } = ReportType

// December 2026: Tuesday the 1st, Sunday the 6th. Times are Bogotá's.
const at = (day: string, time: string) => new Date(`2026-12-${day}T${time}:00-05:00`)

const SINCE_NOVEMBER: AssignedSpan = {
  from: '2026-11-20T08:00:00-05:00',
  until: null,
  realProject: true,
}

function report(
  day: string,
  moment: ReportMoment,
  overrides: Partial<MonthReport> = {},
): MonthReport {
  return {
    date: `2026-12-${day}`,
    moment,
    type: SITE,
    realProject: true,
    heard: true,
    ...overrides,
  }
}

interface Case {
  type?: ReportType
  now: Date
  assigned?: AssignedSpan[]
  reports?: MonthReport[]
  onTime: number
  expected: number
}

describe('monthOnTime: the month’s count of reports on time, for one person', () => {
  it.each<[string, Case]>([
    [
      'the moment in progress, without a report yet, is not missing',
      { now: at('01', '10:00'), onTime: 0, expected: 0 },
    ],
    [
      'a moment that ended without a report is one of the month’s, not on time',
      { now: at('01', '11:30'), onTime: 0, expected: 1 },
    ],
    [
      'a report recorded offline before the moment ended counts on time, however late it arrived',
      { now: at('01', '16:00'), reports: [report('01', MORNING)], onTime: 1, expected: 2 },
    ],
    [
      'a report recorded in the next moment counts for that one, not for the one it missed',
      { now: at('01', '16:00'), reports: [report('01', MIDDAY)], onTime: 1, expected: 2 },
    ],
    [
      'the moment in progress counts once it has its report',
      {
        now: at('01', '16:00'),
        reports: [report('01', MORNING), report('01', MIDDAY), report('01', AFTERNOON)],
        onTime: 3,
        expected: 3,
      },
    ],
    [
      'two reports in one moment are one moment on time',
      {
        now: at('01', '11:30'),
        reports: [report('01', MORNING), report('01', MORNING)],
        onTime: 1,
        expected: 1,
      },
    ],
    [
      'an inaudible report never counts',
      {
        now: at('01', '11:30'),
        reports: [report('01', MORNING, { heard: false })],
        onTime: 0,
        expected: 1,
      },
    ],
    [
      'Sundays neither count nor add: Tuesday to Saturday are the first week’s fifteen',
      { now: at('07', '08:00'), reports: [report('06', MORNING)], onTime: 0, expected: 15 },
    ],
    [
      'a national holiday owes nothing: Tuesday 8 December is never missed',
      { now: at('09', '08:00'), onTime: 0, expected: 18 },
    ],
    [
      'a report on a holiday counts on time, and its moment counts as hers',
      { now: at('09', '08:00'), reports: [report('08', MORNING)], onTime: 1, expected: 19 },
    ],
    [
      'the storekeeper owes nothing on Christmas, and a report then still counts',
      {
        type: STORE,
        now: at('26', '08:00'),
        // Twenty-two working days to the 25th; the 8th owes nothing, the 25th counts for its report.
        reports: [report('25', AFTERNOON, { type: STORE })],
        onTime: 1,
        expected: 21,
      },
    ],
    [
      'whoever started on Thursday at noon owes from that moment on',
      {
        now: at('04', '08:00'),
        assigned: [{ from: '2026-12-03T12:00:00-05:00', until: null, realProject: true }],
        onTime: 0,
        expected: 2,
      },
    ],
    [
      'an assignment that ended on Wednesday at noon owes up to that moment',
      {
        now: at('10', '08:00'),
        assigned: [
          {
            from: '2026-11-20T08:00:00-05:00',
            until: '2026-12-02T12:00:00-05:00',
            realProject: true,
          },
        ],
        onTime: 0,
        expected: 5,
      },
    ],
    [
      'a moment she reported in was hers, assigned or not: never fewer expected than on time',
      {
        now: at('10', '08:00'),
        assigned: [],
        reports: [report('01', MORNING)],
        onTime: 1,
        expected: 1,
      },
    ],
    [
      'a test project owes nothing, and its reports count for nothing',
      {
        now: at('01', '16:00'),
        assigned: [{ ...SINCE_NOVEMBER, realProject: false }],
        reports: [report('01', MORNING, { realProject: false })],
        onTime: 0,
        expected: 0,
      },
    ],
    [
      'a report of another type is not hers to count',
      {
        now: at('01', '11:30'),
        reports: [report('01', MORNING, { type: SAFETY })],
        onTime: 0,
        expected: 1,
      },
    ],
    [
      'a day of another month is not this one’s',
      {
        now: at('01', '10:00'),
        reports: [{ ...report('01', MORNING), date: '2026-11-30' }],
        onTime: 0,
        expected: 0,
      },
    ],
    [
      'the SST owes the morning and the afternoon: her midday report counts for neither',
      {
        type: SAFETY,
        now: at('01', '16:00'),
        reports: [report('01', MIDDAY, { type: SAFETY })],
        onTime: 0,
        expected: 1,
      },
    ],
    [
      'the SST’s two, on time',
      {
        type: SAFETY,
        now: at('02', '08:00'),
        reports: [
          report('01', MORNING, { type: SAFETY }),
          report('01', AFTERNOON, { type: SAFETY }),
        ],
        onTime: 2,
        expected: 2,
      },
    ],
    [
      'the storekeeper owes one a day, from 11:00: a midday one is on time',
      {
        type: STORE,
        now: at('02', '08:00'),
        reports: [report('01', MIDDAY, { type: STORE })],
        onTime: 1,
        expected: 1,
      },
    ],
    [
      'the storekeeper’s afternoon one is on time too',
      {
        type: STORE,
        now: at('02', '08:00'),
        reports: [report('01', AFTERNOON, { type: STORE })],
        onTime: 1,
        expected: 1,
      },
    ],
    [
      'the storekeeper’s morning one is not the day’s report',
      {
        type: STORE,
        now: at('02', '08:00'),
        reports: [report('01', MORNING, { type: STORE })],
        onTime: 0,
        expected: 1,
      },
    ],
    [
      'the storekeeper’s day is not over until it ends',
      { type: STORE, now: at('01', '18:00'), onTime: 0, expected: 0 },
    ],
  ])('%s', (_name, given) => {
    expect(
      monthOnTime({
        month: '2026-12',
        type: given.type ?? SITE,
        now: given.now,
        assigned: given.assigned ?? [SINCE_NOVEMBER],
        reports: given.reports ?? [],
      }),
    ).toEqual({ month: '2026-12', onTime: given.onTime, expected: given.expected })
  })

  it('a month that is over counts all of its working days, holidays out; one still to come, none', () => {
    const count = (month: string) =>
      monthOnTime({
        month,
        type: SITE,
        now: at('02', '08:00'),
        assigned: [{ from: '2026-10-01T08:00:00-05:00', until: null, realProject: true }],
        reports: [],
      })

    // November 2026: thirty days, five of them Sundays and two holidays (Monday 2 and Monday 16).
    expect(count('2026-11')).toEqual({ month: '2026-11', onTime: 0, expected: 23 * 3 })
    expect(count('2027-01')).toEqual({ month: '2027-01', onTime: 0, expected: 0 })
  })
})

describe('wasHeard: a report counts only once it was heard', () => {
  const NOTHING = {
    extractedAt: null,
    residentText: null,
    extractionFailed: false,
    transcripts: [],
  }

  it.each<[string, Partial<Parameters<typeof wasHeard>[0]>, boolean]>([
    ['its review saved what it heard', { extractedAt: '2026-12-01T15:00:00Z' }, true],
    ['she typed it', { residentText: 'Se fundieron las bases del inversor.' }, true],
    ['typed blanks are nothing', { residentText: '   ' }, false],
    [
      'the review could not be done, and the notes say enough',
      { extractionFailed: true, transcripts: ['Hoy se tendió el cable de la fila tres.'] },
      true,
    ],
    [
      'the review could not be done, and the notes are close to silence',
      { extractionFailed: true, transcripts: ['Eh… sí.'] },
      false,
    ],
    [
      'the review could not be done, and nothing was transcribed',
      { extractionFailed: true },
      false,
    ],
    [
      'the review heard noise: its notes do not make it a report',
      { transcripts: ['Gracias por ver el video, suscríbete al canal.'] },
      false,
    ],
    ['nothing reviewed, typed or transcribed yet', {}, false],
  ])('%s', (_name, given, heard) => {
    expect(wasHeard({ ...NOTHING, ...given })).toBe(heard)
  })

  it('the notes are read only when nothing else decides it', () => {
    expect(
      hangsOnTranscripts({ extractedAt: null, residentText: null, extractionFailed: true }),
    ).toBe(true)
    expect(
      hangsOnTranscripts({ extractedAt: null, residentText: ' ', extractionFailed: true }),
    ).toBe(true)
    expect(
      hangsOnTranscripts({
        extractedAt: '2026-12-01T15:00:00Z',
        residentText: null,
        extractionFailed: true,
      }),
    ).toBe(false)
    expect(
      hangsOnTranscripts({ extractedAt: null, residentText: 'Listo.', extractionFailed: true }),
    ).toBe(false)
    expect(
      hangsOnTranscripts({ extractedAt: null, residentText: null, extractionFailed: false }),
    ).toBe(false)
  })
})

describe('each type’s windows are the reminders’ (`pending_moment_reminders`)', () => {
  const MIGRATIONS = new URL('../../../supabase/migrations/', import.meta.url)
  const body =
    readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith('.sql'))
      .toSorted()
      .map((name) => readFileSync(new URL(name, MIGRATIONS), 'utf8'))
      .findLast((sql) => sql.includes('function public.pending_moment_reminders(')) ?? ''

  it('the SST at the morning and the afternoon; the storekeeper once, in the afternoon, from midday', () => {
    expect(body).toContain("(who.role = 'sst' and p_moment in ('manana', 'tarde'))")
    expect(body).toContain("(who.role = 'almacenista' and p_moment = 'tarde')")
    expect(body).toContain(
      "(r.moment = p_moment or (who.owes = 'almacen' and r.moment = 'mediodia'))",
    )
  })
})
