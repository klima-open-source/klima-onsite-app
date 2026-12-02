import type { H3Event } from 'h3'
import type { PendingMomentReminderRow, PendingReminderRow } from '~/features/reports/types'
import type * as ReminderBot from '~~/server/utils/reminder-bot'
import type * as Repository from '~~/server/utils/reports-repository'
import type * as WebPush from '~~/server/utils/web-push'
import { isError } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isOfficeReportDay } from '~/features/notices/notices'
import { REMINDER_SCHEDULE, ReminderSlot } from '~/features/reports/reminders'
import { ReportMoment } from '~/features/reports/types'
import { addDays } from '~/utils/date'
import { PushResult } from '~~/server/utils/web-push'
import vercel from '~~/vercel.json'
import officeReminders from './office-reminders.get'
import momentReminders from './reminders/[moment].get'

// The scheduled jobs that remind residents of each moment's report and the
// office of its own. Supabase, the push services and the robot's sign-in are
// stand-ins; the secret check, the grouping, the claiming and what gets given
// back are the real ones.

const repository = vi.hoisted(() => ({
  pendingMomentReminders: vi.fn<typeof Repository.pendingMomentReminders>(),
  pendingOfficeReminders: vi.fn<typeof Repository.pendingOfficeReminders>(),
  claimReminderSlots: vi.fn<typeof Repository.claimReminderSlots>(),
  releaseReminderSlots: vi.fn<typeof Repository.releaseReminderSlots>(),
  forgetPushSubscription: vi.fn<typeof Repository.forgetPushSubscription>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const { botSession, endBotSession } = vi.hoisted(() => ({
  botSession: vi.fn<typeof ReminderBot.botSession>(),
  endBotSession: vi.fn<typeof ReminderBot.endBotSession>(),
}))
vi.mock('~~/server/utils/reminder-bot', () => ({ botSession, endBotSession }))

const { sendPush } = vi.hoisted(() => ({ sendPush: vi.fn<typeof WebPush.sendPush>() }))
vi.mock('~~/server/utils/web-push', async (importOriginal) => ({
  ...(await importOriginal<typeof WebPush>()),
  sendPush,
}))

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

/** Matches `cronSecret` in vitest.setup.ts. */
const SECRET = 'cron-test-secret'
const ALVARO = '5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const BETO = '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a'
const MAGANGUE = { code: '0054', name: 'Magangué Occidente' }
const GIRON = { code: '0063', name: 'Girón Occidente' }
const HOUR = 3600

let headers: Record<string, string> = {}
vi.stubGlobal('getRequestHeader', (_event: H3Event, name: string) => headers[name.toLowerCase()])

/** `/cron/reminders/<moment>`: the router puts the last segment in `params`. */
const event = { context: { params: {} } } as unknown as H3Event

function subscription(name: string) {
  return {
    endpoint: `https://push.test/${name}`,
    keys: { p256dh: `llave-${name}`, auth: `auth-${name}` },
  }
}

function pending(
  userId: string,
  firstName: string,
  device: string,
  project = MAGANGUE,
): PendingMomentReminderRow {
  return { userId, firstName, project, subscription: subscription(device) }
}

function pendingOffice(userId: string, firstName: string, device: string): PendingReminderRow {
  return { userId, firstName, subscription: subscription(device) }
}

async function answer(handler: (event: H3Event) => Promise<unknown>) {
  try {
    return { status: 200, body: await handler(event) }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, body: null }
  }
}

function callMoment(authorization: string | null, moment: string = ReportMoment.MIDDAY) {
  headers = authorization === null ? {} : { authorization }
  event.context.params = { moment }
  return answer(momentReminders)
}

function callOffice(authorization: string | null) {
  headers = authorization === null ? {} : { authorization }
  event.context.params = {}
  return answer(officeReminders)
}

/** Stands in for the claims table: each person once per day and slot, whoever asks first. */
function claimsLikeTheDatabase() {
  const taken = new Set<string>()
  repository.claimReminderSlots.mockImplementation(async (_event, _token, date, slot, ids) => {
    // Let the other run get this far too before either one claims.
    await Promise.resolve()
    return ids.filter((id) => {
      const key = `${date}:${slot}:${id}`
      if (taken.has(key)) return false
      taken.add(key)
      return true
    })
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Monday 2026-11-30, 12:30 p.m. in Colombia: the midday run.
  vi.setSystemTime(new Date('2026-11-30T17:30:00Z'))
  for (const mock of [...Object.values(repository), botSession, endBotSession, sendPush])
    mock.mockReset()
  botSession.mockResolvedValue('bot-token')
  endBotSession.mockResolvedValue()
  // Nobody was claimed by another run, unless a test says so.
  repository.claimReminderSlots.mockImplementation(async (_e, _t, _d, _s, ids) => ids)
  repository.releaseReminderSlots.mockResolvedValue()
  repository.forgetPushSubscription.mockResolvedValue()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('every reminder route checks the scheduler', () => {
  it.each([
    ['no secret', null],
    ['a wrong secret', 'Bearer otro-secreto'],
    ['the secret without its scheme', SECRET],
    ['the secret with something more', `Bearer ${SECRET}x`],
  ])('answers 401 to %s, and touches nothing', async (_case, authorization) => {
    expect((await callMoment(authorization)).status).toBe(401)
    expect((await callOffice(authorization)).status).toBe(401)

    expect(botSession).not.toHaveBeenCalled()
    expect(repository.pendingMomentReminders).not.toHaveBeenCalled()
    expect(repository.pendingOfficeReminders).not.toHaveBeenCalled()
    expect(sendPush).not.toHaveBeenCalled()
  })
})

describe('GET /cron/reminders/:moment', () => {
  it.each(['inicio', 'cierre', 'oficina', ''])(
    'refuses «%s»: only the three moments have a route',
    async (moment) => {
      const { status } = await callMoment(`Bearer ${SECRET}`, moment)

      expect(status).toBe(400)
      expect(botSession).not.toHaveBeenCalled()
    },
  )

  it('asks for the midday of the Colombian day, and reminds each person once, of their project', async () => {
    repository.pendingMomentReminders.mockResolvedValue([
      pending(ALVARO, 'Alvaro', 'alvaro-celular'),
      pending(BETO, 'Beto', 'beto-celular', GIRON),
      pending(ALVARO, 'Alvaro', 'alvaro-tableta'),
    ])
    sendPush.mockResolvedValue(PushResult.SENT)

    const { status, body } = await callMoment(`Bearer ${SECRET}`, ReportMoment.MIDDAY)

    expect(status).toBe(200)
    expect(body).toEqual({ sent: 3, gone: 0, failed: 0 })
    expect(repository.pendingMomentReminders).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
      ReportMoment.MIDDAY,
    )
    expect(repository.claimReminderSlots).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
      ReminderSlot.MIDDAY,
      [ALVARO, BETO],
    )
    const alvaro = {
      title: 'Klima Onsite',
      body: 'Alvaro, falta tu reporte del mediodía en 0054 · Magangué Occidente. Toca para grabarlo.',
      // Tapping it only brings the app forward, on the report screen.
      url: '/',
      // A duplicate that still slips through replaces this one instead of adding a second.
      tag: 'reminder:2026-11-30:mediodia',
    }
    // Kept for the phone until 3:00 p.m., when the midday is over: two and a half hours.
    expect(sendPush).toHaveBeenCalledWith(event, subscription('alvaro-celular'), alvaro, 2.5 * HOUR)
    expect(sendPush).toHaveBeenCalledWith(event, subscription('alvaro-tableta'), alvaro, 2.5 * HOUR)
    expect(sendPush).toHaveBeenCalledWith(
      event,
      subscription('beto-celular'),
      {
        ...alvaro,
        body: 'Beto, falta tu reporte del mediodía en 0063 · Girón Occidente. Toca para grabarlo.',
      },
      2.5 * HOUR,
    )
  })

  it('claims everyone first, gives back who got nothing, and forgets the phones that are gone', async () => {
    repository.pendingMomentReminders.mockResolvedValue([
      pending(ALVARO, 'Alvaro', 'alvaro-celular'),
      pending(BETO, 'Beto', 'beto-celular'),
      pending(ALVARO, 'Alvaro', 'alvaro-viejo'),
    ])
    repository.claimReminderSlots.mockImplementation(async (_e, _t, _d, _s, ids) => {
      // Claimed before a single push leaves, so a second run at the same time finds them taken.
      expect(sendPush).not.toHaveBeenCalled()
      return ids
    })
    sendPush.mockImplementation(async (_event, target) => {
      if (target.endpoint.endsWith('alvaro-celular')) return PushResult.SENT
      if (target.endpoint.endsWith('alvaro-viejo')) return PushResult.GONE
      return PushResult.FAILED
    })

    const { body } = await callMoment(`Bearer ${SECRET}`)

    expect(body).toEqual({ sent: 1, gone: 1, failed: 1 })
    // Beto's only phone failed: his claim is given back so a later run tries again.
    expect(repository.releaseReminderSlots).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
      ReminderSlot.MIDDAY,
      [BETO],
    )
    expect(repository.forgetPushSubscription).toHaveBeenCalledExactlyOnceWith(
      event,
      'https://push.test/alvaro-viejo',
      'bot-token',
    )
  })

  it('nobody is pushed twice when two runs overlap', async () => {
    repository.pendingMomentReminders.mockResolvedValue([
      pending(ALVARO, 'Alvaro', 'alvaro-celular'),
      pending(BETO, 'Beto', 'beto-celular'),
    ])
    claimsLikeTheDatabase()
    sendPush.mockResolvedValue(PushResult.SENT)

    const [first, second] = await Promise.all([
      callMoment(`Bearer ${SECRET}`),
      callMoment(`Bearer ${SECRET}`),
    ])

    expect(repository.claimReminderSlots).toHaveBeenCalledTimes(2)
    expect(sendPush).toHaveBeenCalledTimes(2)
    expect(sendPush.mock.calls.map(([, target]) => target.endpoint).sort()).toEqual([
      'https://push.test/alvaro-celular',
      'https://push.test/beto-celular',
    ])
    expect([first.body, second.body]).toEqual(
      expect.arrayContaining([
        { sent: 2, gone: 0, failed: 0 },
        { sent: 0, gone: 0, failed: 0 },
      ]),
    )
    expect(repository.releaseReminderSlots).not.toHaveBeenCalled()
  })

  it('gives everyone back when no push got through, so the next run tries again', async () => {
    vi.setSystemTime(new Date('2026-11-30T13:30:00Z'))
    repository.pendingMomentReminders.mockResolvedValue([
      pending(ALVARO, 'Alvaro', 'alvaro-celular'),
      pending(BETO, 'Beto', 'beto-celular'),
    ])
    sendPush.mockResolvedValue(PushResult.FAILED)

    const { body } = await callMoment(`Bearer ${SECRET}`, ReportMoment.MORNING)

    expect(body).toEqual({ sent: 0, gone: 0, failed: 2 })
    expect(repository.releaseReminderSlots).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
      ReminderSlot.MORNING,
      [ALVARO, BETO],
    )
  })

  it('asks about the Colombian day when a late run is already tomorrow in UTC', async () => {
    // 8:30 p.m. on Monday in Colombia, by hand: Tuesday in UTC, half an hour
    // before the afternoon reminder stops being worth anything.
    vi.setSystemTime(new Date('2026-12-01T01:30:00Z'))
    repository.pendingMomentReminders.mockResolvedValue([pending(ALVARO, 'Alvaro', 'alvaro')])
    sendPush.mockResolvedValue(PushResult.SENT)

    await callMoment(`Bearer ${SECRET}`, ReportMoment.AFTERNOON)

    expect(repository.pendingMomentReminders).toHaveBeenCalledWith(
      event,
      'bot-token',
      '2026-11-30',
      ReportMoment.AFTERNOON,
    )
    expect(sendPush).toHaveBeenCalledWith(
      event,
      subscription('alvaro'),
      expect.objectContaining({ tag: 'reminder:2026-11-30:tarde' }),
      30 * 60,
    )
  })

  it('sends nothing, and does not even sign in, once the moment is over', async () => {
    // 11:30 a.m.: the morning reminder would arrive when the morning is gone.
    vi.setSystemTime(new Date('2026-11-30T16:30:00Z'))

    const { status, body } = await callMoment(`Bearer ${SECRET}`, ReportMoment.MORNING)

    expect(status).toBe(200)
    expect(body).toEqual({ sent: 0, gone: 0, failed: 0 })
    expect(botSession).not.toHaveBeenCalled()
    expect(sendPush).not.toHaveBeenCalled()
  })

  it.each([
    // 10:00 a.m.: a run by hand would remind of the afternoon in the morning, and
    // claim everyone's afternoon slot, so the 5:00 p.m. run would pass them over.
    { moment: ReportMoment.AFTERNOON, at: '2026-11-30T15:00:00Z' },
    { moment: ReportMoment.MIDDAY, at: '2026-11-30T15:00:00Z' },
    // 4:30 a.m.: the working day has not begun.
    { moment: ReportMoment.MORNING, at: '2026-11-30T09:30:00Z' },
  ])(
    'does nothing for the $moment before it has begun, and does not even sign in',
    async ({ moment, at }) => {
      vi.setSystemTime(new Date(at))
      repository.pendingMomentReminders.mockResolvedValue([pending(ALVARO, 'Alvaro', 'alvaro')])
      sendPush.mockResolvedValue(PushResult.SENT)

      const { status, body } = await callMoment(`Bearer ${SECRET}`, moment)

      expect(status).toBe(200)
      expect(body).toEqual({ sent: 0, gone: 0, failed: 0 })
      expect(botSession).not.toHaveBeenCalled()
      expect(repository.claimReminderSlots).not.toHaveBeenCalled()
      expect(sendPush).not.toHaveBeenCalled()
    },
  )

  it.each([
    // Sunday 2026-11-29, Colombia: 8:30 a.m., 12:30 p.m. and 5:00 p.m.
    { moment: ReportMoment.MORNING, at: '2026-11-29T13:30:00Z' },
    { moment: ReportMoment.MIDDAY, at: '2026-11-29T17:30:00Z' },
    { moment: ReportMoment.AFTERNOON, at: '2026-11-29T22:00:00Z' },
  ])('does nothing for the $moment on a Sunday', async ({ moment, at }) => {
    vi.setSystemTime(new Date(at))
    repository.pendingMomentReminders.mockResolvedValue([pending(ALVARO, 'Alvaro', 'alvaro')])
    sendPush.mockResolvedValue(PushResult.SENT)

    const { status, body } = await callMoment(`Bearer ${SECRET}`, moment)

    expect(status).toBe(200)
    expect(body).toEqual({ sent: 0, gone: 0, failed: 0 })
    expect(botSession).not.toHaveBeenCalled()
    expect(repository.claimReminderSlots).not.toHaveBeenCalled()
    expect(sendPush).not.toHaveBeenCalled()
  })

  it('reminds as soon as the moment has begun, on a Saturday too', async () => {
    // Saturday 2026-12-05, 3:00 p.m. in Colombia: the afternoon has just begun.
    vi.setSystemTime(new Date('2026-12-05T20:00:00Z'))
    repository.pendingMomentReminders.mockResolvedValue([pending(ALVARO, 'Alvaro', 'alvaro')])
    sendPush.mockResolvedValue(PushResult.SENT)

    const { body } = await callMoment(`Bearer ${SECRET}`, ReportMoment.AFTERNOON)

    expect(body).toEqual({ sent: 1, gone: 0, failed: 0 })
    expect(repository.pendingMomentReminders).toHaveBeenCalledWith(
      event,
      'bot-token',
      '2026-12-05',
      ReportMoment.AFTERNOON,
    )
  })

  it('claims nothing when nobody is pending', async () => {
    repository.pendingMomentReminders.mockResolvedValue([])

    const { body } = await callMoment(`Bearer ${SECRET}`)

    expect(body).toEqual({ sent: 0, gone: 0, failed: 0 })
    expect(repository.claimReminderSlots).not.toHaveBeenCalled()
  })

  it('still answers when forgetting a dead phone fails', async () => {
    repository.pendingMomentReminders.mockResolvedValue([
      pending(ALVARO, 'Alvaro', 'alvaro-celular'),
      pending(ALVARO, 'Alvaro', 'alvaro-viejo'),
    ])
    sendPush.mockImplementation(async (_event, target) =>
      target.endpoint.endsWith('viejo') ? PushResult.GONE : PushResult.SENT,
    )
    repository.forgetPushSubscription.mockRejectedValue(new Error('Supabase is down'))

    const { status, body } = await callMoment(`Bearer ${SECRET}`)

    expect(status).toBe(200)
    expect(body).toEqual({ sent: 1, gone: 1, failed: 0 })
    expect(repository.releaseReminderSlots).not.toHaveBeenCalled()
  })

  it('signs the robot out when the run ends, and also when the run fails', async () => {
    repository.pendingMomentReminders.mockResolvedValue([])
    await callMoment(`Bearer ${SECRET}`)
    expect(endBotSession).toHaveBeenCalledWith(event, 'bot-token')

    endBotSession.mockClear()
    repository.pendingMomentReminders.mockRejectedValue(new Error('Supabase is down'))
    await expect(callMoment(`Bearer ${SECRET}`)).rejects.toThrow('Supabase is down')

    expect(endBotSession).toHaveBeenCalledWith(event, 'bot-token')
  })
})

describe('GET /cron/office-reminders', () => {
  beforeEach(() => {
    // Monday, 3:00 p.m. in Colombia.
    vi.setSystemTime(new Date('2026-11-30T20:00:00Z'))
  })

  it('reminds whoever owes today’s office report, and opens the notices', async () => {
    repository.pendingOfficeReminders.mockResolvedValue([
      pendingOffice(ALVARO, 'Karol', 'karol-portatil'),
      pendingOffice(BETO, '', 'sin-nombre'),
    ])
    sendPush.mockResolvedValue(PushResult.SENT)

    const { status, body } = await callOffice(`Bearer ${SECRET}`)

    expect(status).toBe(200)
    expect(body).toEqual({ sent: 2, gone: 0, failed: 0 })
    expect(repository.pendingOfficeReminders).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
    )
    expect(repository.claimReminderSlots).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
      ReminderSlot.OFFICE,
      [ALVARO, BETO],
    )
    // Due until the day ends: nine hours from 3:00 p.m.
    expect(sendPush).toHaveBeenCalledWith(
      event,
      subscription('karol-portatil'),
      {
        title: 'Klima Onsite',
        body: 'Karol, hoy toca el reporte de oficina. Toca para enviarlo.',
        url: '/avisos',
        tag: 'reminder:2026-11-30:oficina',
      },
      9 * HOUR,
    )
    expect(sendPush).toHaveBeenCalledWith(
      event,
      subscription('sin-nombre'),
      expect.objectContaining({ body: 'Hoy toca el reporte de oficina. Toca para enviarlo.' }),
      9 * HOUR,
    )
    expect(endBotSession).toHaveBeenCalledWith(event, 'bot-token')
  })

  it('office reminders do nothing on a Tuesday', async () => {
    vi.setSystemTime(new Date('2026-12-01T20:00:00Z'))

    const { status, body } = await callOffice(`Bearer ${SECRET}`)

    expect(status).toBe(200)
    expect(body).toEqual({ sent: 0, gone: 0, failed: 0 })
    expect(botSession).not.toHaveBeenCalled()
    expect(repository.pendingOfficeReminders).not.toHaveBeenCalled()
    expect(sendPush).not.toHaveBeenCalled()
  })

  it('gives back whoever got nothing, like the reports’ reminders', async () => {
    repository.pendingOfficeReminders.mockResolvedValue([
      pendingOffice(ALVARO, 'Karol', 'karol-portatil'),
    ])
    sendPush.mockResolvedValue(PushResult.GONE)

    const { body } = await callOffice(`Bearer ${SECRET}`)

    expect(body).toEqual({ sent: 0, gone: 1, failed: 0 })
    expect(repository.releaseReminderSlots).toHaveBeenCalledExactlyOnceWith(
      event,
      'bot-token',
      '2026-11-30',
      ReminderSlot.OFFICE,
      [ALVARO],
    )
    expect(repository.forgetPushSubscription).toHaveBeenCalledExactlyOnceWith(
      event,
      'https://push.test/karol-portatil',
      'bot-token',
    )
  })
})

/**
 * What `vercel.json` must schedule, in UTC: Colombia is UTC−5 all year. The
 * slot says which reminder each job sends, and so at what hour the app tells
 * people it arrives (`REMINDER_SCHEDULE`).
 */
const CRON_SCHEDULE_UTC: { path: string; schedule: string; slot?: ReminderSlot }[] = [
  { path: '/cron/solarverso', schedule: '0 9 * * *' },
  { path: '/cron/reminders/manana', schedule: '30 13 * * 1-6', slot: ReminderSlot.MORNING },
  { path: '/cron/reminders/mediodia', schedule: '30 17 * * 1-6', slot: ReminderSlot.MIDDAY },
  { path: '/cron/reminders/tarde', schedule: '0 22 * * 1-6', slot: ReminderSlot.AFTERNOON },
  { path: '/cron/office-reminders', schedule: '0 20 * * 1,3,5', slot: ReminderSlot.OFFICE },
  // The O&M sweep: 5:30 a.m., away from Solarverso's hour and every reminder's, with Hobby's hour of drift.
  { path: '/cron/oym-sweep', schedule: '30 10 * * *' },
]

/** A cron's minute and hour (UTC) as the app writes the hour in Colombia: «8:30 a. m.». */
function colombianTime(schedule: string): string {
  const [minute = '', hour = ''] = schedule.split(' ')
  const local = (Number(hour) + 24 - 5) % 24
  return `${local % 12 || 12}:${minute.padStart(2, '0')} ${local < 12 ? 'a. m.' : 'p. m.'}`
}

describe('vercel.json', () => {
  it('schedules exactly these jobs, at these hours', () => {
    expect(vercel.crons).toHaveLength(CRON_SCHEDULE_UTC.length)
    expect(vercel.crons).toEqual(
      expect.arrayContaining(CRON_SCHEDULE_UTC.map(({ path, schedule }) => ({ path, schedule }))),
    )
  })

  it('sends each reminder at the hour the app tells people', () => {
    for (const { schedule, slot } of CRON_SCHEDULE_UTC) {
      if (slot) expect(colombianTime(schedule)).toBe(REMINDER_SCHEDULE[slot])
    }
  })

  it('reminds of the office report on the days it is due, and of the reports Monday to Saturday', () => {
    const weekdays = (path: string) =>
      CRON_SCHEDULE_UTC.find((job) => job.path === path)?.schedule.split(' ')[4]
    // The days of the week of Monday 2026-11-30, as cron numbers them (0 is Sunday).
    const week = Array.from({ length: 7 }, (_, offset) => addDays('2026-11-30', offset))
    const officeDays = week
      .filter((day) => isOfficeReportDay(day))
      .map((day) => new Date(`${day}T00:00:00Z`).getUTCDay())

    expect(weekdays('/cron/office-reminders')).toBe(officeDays.join(','))
    expect(weekdays('/cron/reminders/manana')).toBe('1-6')
  })
})
