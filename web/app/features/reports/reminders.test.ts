import type { PendingMomentReminderRow } from '~/features/reports/types'
import { describe, expect, it } from 'vitest'
import {
  fitPushMessage,
  applicationServerKey,
  groupByUser,
  MOMENT_REMINDER_TIMES,
  MOMENT_SLOTS,
  officeReminderMessage,
  offersReminder,
  pushState,
  REMINDER_DESTINATIONS,
  REMINDER_SCHEDULE,
  reminderMessage,
  ReminderSlot,
  reminderTag,
  reminderTtlSeconds,
} from '~/features/reports/reminders'
import { PushMessageSchema } from '~/features/reports/schemas'
import { PushState, ReportMoment } from '~/features/reports/types'

const MAGANGUE = { code: '0054', name: 'Magangué Occidente' }

function row(userId: string, endpoint: string): PendingMomentReminderRow {
  return {
    userId,
    firstName: 'Alvaro',
    project: MAGANGUE,
    subscription: { endpoint, keys: { p256dh: `llave-${endpoint}`, auth: `auth-${endpoint}` } },
  }
}

describe('reminderMessage', () => {
  it('names the person, the moment missing and the project, by code and name', () => {
    expect(reminderMessage('Alvaro', ReportMoment.MORNING, MAGANGUE)).toEqual({
      title: 'Klima Onsite',
      body: 'Alvaro, falta tu reporte de la mañana en 0054 · Magangué Occidente. Toca para grabarlo.',
    })
    expect(reminderMessage('Alvaro', ReportMoment.MIDDAY, MAGANGUE).body).toBe(
      'Alvaro, falta tu reporte del mediodía en 0054 · Magangué Occidente. Toca para grabarlo.',
    )
    expect(reminderMessage('Alvaro', ReportMoment.AFTERNOON, MAGANGUE).body).toBe(
      'Alvaro, falta tu reporte de la tarde en 0054 · Magangué Occidente. Toca para grabarlo.',
    )
  })

  it('starts with the reminder itself when the person has no name on record', () => {
    expect(reminderMessage('', ReportMoment.MORNING, MAGANGUE).body).toBe(
      'Falta tu reporte de la mañana en 0054 · Magangué Occidente. Toca para grabarlo.',
    )
    expect(reminderMessage('  ', ReportMoment.AFTERNOON, MAGANGUE).body).toBe(
      'Falta tu reporte de la tarde en 0054 · Magangué Occidente. Toca para grabarlo.',
    )
  })
})

describe('officeReminderMessage', () => {
  it('tells whoever owes it that today is the office report', () => {
    expect(officeReminderMessage('Karol')).toEqual({
      title: 'Klima Onsite',
      body: 'Karol, hoy toca el reporte de oficina. Toca para enviarlo.',
    })
    expect(officeReminderMessage('').body).toBe(
      'Hoy toca el reporte de oficina. Toca para enviarlo.',
    )
  })
})

describe('REMINDER_SCHEDULE', () => {
  it('gives every slot the hour it goes out, in Colombia', () => {
    expect(REMINDER_SCHEDULE).toEqual({
      [ReminderSlot.MORNING]: '8:30 a. m.',
      [ReminderSlot.MIDDAY]: '12:30 p. m.',
      [ReminderSlot.AFTERNOON]: '5:00 p. m.',
      [ReminderSlot.OFFICE]: '3:00 p. m.',
    })
  })

  it('says when the reminders of the day’s three reports go out, in order', () => {
    expect(MOMENT_REMINDER_TIMES).toBe('8:30 a. m., 12:30 p. m. y 5:00 p. m.')
  })

  it('reminds each moment in its own slot', () => {
    expect(MOMENT_SLOTS).toEqual({
      [ReportMoment.MORNING]: ReminderSlot.MORNING,
      [ReportMoment.MIDDAY]: ReminderSlot.MIDDAY,
      [ReportMoment.AFTERNOON]: ReminderSlot.AFTERNOON,
    })
  })
})

describe('REMINDER_DESTINATIONS', () => {
  it('opens the report screen for a moment, and the notices for the office report', () => {
    expect(REMINDER_DESTINATIONS).toEqual({
      [ReminderSlot.MORNING]: '/',
      [ReminderSlot.MIDDAY]: '/',
      [ReminderSlot.AFTERNOON]: '/',
      [ReminderSlot.OFFICE]: '/avisos',
    })
  })
})

describe('reminderTag', () => {
  it('is one per day and slot, so a second notification of the same replaces the first', () => {
    expect(reminderTag('2026-11-30', ReminderSlot.MIDDAY)).toBe('reminder:2026-11-30:mediodia')
    expect(reminderTag('2026-11-30', ReminderSlot.OFFICE)).toBe('reminder:2026-11-30:oficina')
    expect(reminderTag('2026-11-30', ReminderSlot.MORNING)).not.toBe(
      reminderTag('2026-11-30', ReminderSlot.AFTERNOON),
    )
    expect(reminderTag('2026-11-30', ReminderSlot.MORNING)).not.toBe(
      reminderTag('2026-12-01', ReminderSlot.MORNING),
    )
  })
})

describe('reminderTtlSeconds', () => {
  const HOUR = 3600

  it('lets the push service keep trying until the moment of the report is over', () => {
    // 8:30 a.m. in Colombia: the morning ends at 11:00.
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.MORNING, new Date('2026-11-30T13:30:00Z')),
    ).toBe(2.5 * HOUR)
    // 12:30 p.m.: the midday ends at 3:00.
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.MIDDAY, new Date('2026-11-30T17:30:00Z')),
    ).toBe(2.5 * HOUR)
    // 5:00 p.m.: nobody records the afternoon report after 9:00.
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.AFTERNOON, new Date('2026-11-30T22:00:00Z')),
    ).toBe(4 * HOUR)
    // 3:00 p.m.: the office report is due until the day ends.
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.OFFICE, new Date('2026-11-30T20:00:00Z')),
    ).toBe(9 * HOUR)
  })

  it('counts from when the run actually starts, however late the scheduler is', () => {
    // The 12:30 run at 1:29, an hour late.
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.MIDDAY, new Date('2026-11-30T18:29:00Z')),
    ).toBe(HOUR + 31 * 60)
  })

  it('is zero once the moment is over: such a reminder is not sent at all', () => {
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.MORNING, new Date('2026-11-30T16:00:00Z')),
    ).toBe(0)
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.AFTERNOON, new Date('2026-12-01T03:30:00Z')),
    ).toBe(0)
    expect(
      reminderTtlSeconds('2026-11-30', ReminderSlot.OFFICE, new Date('2026-12-01T05:00:00Z')),
    ).toBe(0)
  })
})

describe('groupByUser', () => {
  it('sends one reminder per person, to every phone they have', () => {
    const grouped = groupByUser([
      row('u1', 'https://push.test/1'),
      row('u2', 'https://push.test/2'),
      row('u1', 'https://push.test/3'),
    ])

    expect(grouped).toHaveLength(2)
    expect(grouped[0]).toEqual({
      userId: 'u1',
      firstName: 'Alvaro',
      project: MAGANGUE,
      subscriptions: [
        {
          endpoint: 'https://push.test/1',
          keys: { p256dh: 'llave-https://push.test/1', auth: 'auth-https://push.test/1' },
        },
        {
          endpoint: 'https://push.test/3',
          keys: { p256dh: 'llave-https://push.test/3', auth: 'auth-https://push.test/3' },
        },
      ],
    })
    expect(grouped[1]?.subscriptions).toHaveLength(1)
  })
})

describe('offersReminder', () => {
  const TODAY = '2026-11-30'

  it('offers reminders only where they can be turned on and nobody answered yet', () => {
    expect(offersReminder({ state: PushState.ASKABLE, dismissedOn: null, today: TODAY })).toBe(true)
    expect(offersReminder({ state: PushState.ENABLED, dismissedOn: null, today: TODAY })).toBe(
      false,
    )
    expect(offersReminder({ state: PushState.DECLINED, dismissedOn: null, today: TODAY })).toBe(
      false,
    )
    expect(offersReminder({ state: PushState.UNSUPPORTED, dismissedOn: null, today: TODAY })).toBe(
      false,
    )
  })

  it('waits a week after «Ahora no» before asking again', () => {
    const ask = (dismissedOn: string) =>
      offersReminder({ state: PushState.ASKABLE, dismissedOn, today: TODAY })
    expect(ask('2026-11-30')).toBe(false)
    expect(ask('2026-11-24')).toBe(false)
    expect(ask('2026-11-23')).toBe(true)
  })
})

describe('pushState', () => {
  const askable = {
    supported: true,
    permission: 'default',
    subscribed: false,
    declined: false,
  } as const

  it('offers nothing where notifications cannot arrive, or before the phone has answered', () => {
    expect(pushState({ ...askable, supported: false })).toBe(PushState.UNSUPPORTED)
    expect(pushState({ ...askable, subscribed: null })).toBe(PushState.UNSUPPORTED)
  })

  it('asks while the person has neither said yes nor no', () => {
    expect(pushState(askable)).toBe(PushState.ASKABLE)
    // Allowed once, but the subscription on this phone is not theirs (or there is none).
    expect(pushState({ ...askable, permission: 'granted' })).toBe(PushState.ASKABLE)
  })

  it('is on only with permission and this person’s own subscription', () => {
    expect(pushState({ ...askable, permission: 'granted', subscribed: true })).toBe(
      PushState.ENABLED,
    )
  })

  it('stops asking after «Ahora no» or a refusal in the browser', () => {
    expect(pushState({ ...askable, declined: true })).toBe(PushState.DECLINED)
    expect(pushState({ ...askable, permission: 'denied' })).toBe(PushState.DECLINED)
  })
})

describe('applicationServerKey', () => {
  it('decodes the VAPID public key into the bytes Safari asks for', () => {
    // 01 02 03 ff ef: base64 "AQID/+8=", which base64url writes "AQID_-8".
    expect([...applicationServerKey('AQID_-8')]).toEqual([1, 2, 3, 255, 239])
  })

  it('gives the 65 bytes of a real-sized key, whatever padding it lacks', () => {
    const key = Buffer.from(Uint8Array.from({ length: 65 }, (_, i) => i)).toString('base64url')

    expect(key).not.toContain('=')
    expect([...applicationServerKey(key)]).toEqual(Array.from({ length: 65 }, (_, i) => i))
  })
})

describe('fitPushMessage', () => {
  const message = { title: 'Klima Onsite', url: '/', tag: 'reminder:2026-11-30:manana' }

  it('leaves a message that fits exactly as it is', () => {
    const fits = { ...message, body: 'Alvaro, falta tu reporte. Toca para grabarlo.' }
    expect(fitPushMessage(fits)).toEqual(fits)
  })

  it('cuts a body that is too long instead of dropping the whole message', () => {
    const long = reminderMessage('Alvaro', ReportMoment.MORNING, {
      code: '0054',
      name: 'Magangué Occidente '.repeat(40),
    })
    expect(long.body.length).toBeGreaterThan(500)

    const fitted = fitPushMessage({ ...message, ...long })

    expect(fitted.body.length).toBeLessThanOrEqual(500)
    expect(fitted.body.endsWith('…')).toBe(true)
    expect(
      fitted.body.startsWith('Alvaro, falta tu reporte de la mañana en 0054 · Magangué Occidente'),
    ).toBe(true)
    expect(PushMessageSchema.safeParse(fitted).success).toBe(true)
  })

  it('refuses a message whose destination is not a path inside the app', () => {
    expect(() => fitPushMessage({ ...message, body: 'x', url: '//evil.test' })).toThrow()
  })
})
