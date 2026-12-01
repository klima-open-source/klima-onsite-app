import type { ReportActivity } from './schemas'
import { describe, expect, it } from 'vitest'
import { ActivityStatus } from '~/features/reports/types'
import {
  AbsenceSchema,
  OvertimeSchema,
  PushMessageSchema,
  ReportSubmissionRequestSchema,
} from './schemas'

/** What the old app sent as `kind` for its closing report: the server no longer reads it. */
const OLD_APP_CLOSING = 'cierre'

const ACTIVITY: ReportActivity = {
  description: 'Hincado mg 2',
  company: 'Solé',
  status: ActivityStatus.PLANNED,
  planned: true,
  progressPct: null,
  varianceReason: null,
  edt: null,
}

/** A report as this app sends it: the server names its moment, so it carries none. */
function report(overrides: Record<string, unknown> = {}) {
  return {
    id: '20000000-0000-0000-0000-000000000001',
    projectId: '10000000-0000-0000-0000-000000000001',
    reportDate: '2026-11-27',
    capturedAt: '2026-11-27T12:00:00.000Z',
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
    ...overrides,
  }
}

function problems(input: unknown): string[] {
  const parsed = ReportSubmissionRequestSchema.safeParse(input)
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)
}

describe('the report as the phone sends it', () => {
  it('accepts a voice report with nothing but who, where and when', () => {
    expect(problems(report())).toEqual([])
  })

  it('accepts a schedule item only in its numbered form', () => {
    const closed = { ...ACTIVITY, status: ActivityStatus.DONE }
    expect(problems(report({ activities: [{ ...closed, edt: '7.1.3' }] }))).toEqual([])
    expect(problems(report({ activities: [{ ...closed, edt: '7.1.3; x' }] }))).not.toEqual([])
  })
})

describe('ReportSubmissionRequestSchema', () => {
  function requestProblems(input: unknown): string[] {
    const parsed = ReportSubmissionRequestSchema.safeParse(input)
    return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)
  }

  it('accepts the payload of the cached old app', () => {
    // It sends `kind` — the moment it picked, as the old app named it — and
    // `reportDate`, and knows nothing of `clientNow`.
    expect(requestProblems(report({ kind: OLD_APP_CLOSING }))).toEqual([])
  })

  it('accepts the payload of this app, which names no moment', () => {
    expect(requestProblems(report())).toEqual([])
  })

  it("accepts the phone's clock as a date", () => {
    expect(requestProblems(report({ clientNow: '2026-11-27T12:05:00.000Z' }))).toEqual([])
  })

  it('refuses a clock that is not a date', () => {
    expect(requestProblems(report({ clientNow: 'ahora' })).length).toBeGreaterThan(0)
  })
})

describe('AbsenceSchema', () => {
  it('rejects an absence of nobody', () => {
    const base = { company: 'Solé', who: '', reason: null }
    expect(AbsenceSchema.safeParse({ ...base, count: 1 }).success).toBe(true)
    expect(AbsenceSchema.safeParse({ ...base, count: 0 }).success).toBe(false)
  })
})

describe('OvertimeSchema', () => {
  it('rejects a day longer than 24 hours', () => {
    const base = { company: 'Solé', who: '', people: 3, reason: null }
    expect(OvertimeSchema.safeParse({ ...base, hours: 2 }).success).toBe(true)
    expect(OvertimeSchema.safeParse({ ...base, hours: 25 }).success).toBe(false)
  })
})

describe('PushMessageSchema', () => {
  const base = { title: 'Klima Onsite', body: 'Falta tu reporte.' }

  it('accepts a path inside the app', () => {
    expect(PushMessageSchema.safeParse({ ...base, url: '/?k=inicio&p=p1' }).success).toBe(true)
  })

  it.each(['//evil.test', '/\\evil.test', 'https://evil.test', 'avisos'])(
    'refuses %s as the place a tap leads to',
    (url) => {
      expect(PushMessageSchema.safeParse({ ...base, url }).success).toBe(false)
    },
  )
})
