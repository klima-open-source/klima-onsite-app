/**
 * Reminders on the phone: what a notification says, where tapping it leads,
 * how long it is worth delivering, and whether to offer them at all. Pure
 * rules; the scheduled jobs are under `server/routes/cron/`
 * (`server/utils/send-reminders.ts`), the phone's side `usePushReminders` and
 * the service worker.
 */
import type { PushMessage } from '~/features/reports/schemas'
import type {
  PendingReminder,
  PendingReminderRow,
  PushStatus,
  ReminderProject,
} from '~/features/reports/types'
import { APP_BRANDING, APP_TIME_ZONE, APP_UTC_OFFSET } from '~/config/app'
import { REPORT_MOMENT_NAMES } from '~/features/reports/labels'
import { AFTERNOON_FROM_HOUR, MIDDAY_FROM_HOUR } from '~/features/reports/moments'
import { PUSH_BODY_MAX, PushMessageSchema } from '~/features/reports/schemas'
import { PushState, ReportMoment } from '~/features/reports/types'
import { addDays, hourIn, todayIn } from '~/utils/date'

/** What a reminder is about: a moment's report, or the office report. Each at most once a day. */
export enum ReminderSlot {
  MORNING = 'manana',
  MIDDAY = 'mediodia',
  AFTERNOON = 'tarde',
  OFFICE = 'oficina',
}

/**
 * When each reminder goes out, in Colombia, as people are told. The scheduler's
 * own hours are in `vercel.json` (UTC); a test holds the two together.
 */
export const REMINDER_SCHEDULE: Record<ReminderSlot, string> = {
  [ReminderSlot.MORNING]: '8:30 a. m.',
  [ReminderSlot.MIDDAY]: '12:30 p. m.',
  [ReminderSlot.AFTERNOON]: '5:00 p. m.',
  [ReminderSlot.OFFICE]: '3:00 p. m.',
}

/** The slot of each moment's reminder. */
export const MOMENT_SLOTS: Record<ReportMoment, ReminderSlot> = {
  [ReportMoment.MORNING]: ReminderSlot.MORNING,
  [ReportMoment.MIDDAY]: ReminderSlot.MIDDAY,
  [ReportMoment.AFTERNOON]: ReminderSlot.AFTERNOON,
}

const MOMENT_TIMES = Object.values(ReportMoment).map(
  (moment) => REMINDER_SCHEDULE[MOMENT_SLOTS[moment]],
)

/**
 * «8:30 a. m., 12:30 p. m. y 5:00 p. m.»: when the reminders of the day's reports go out.
 * Joined by hand, not with `Intl.ListFormat`: this runs on the phone as the app
 * loads, and an older browser without it would break the whole screen.
 */
export const MOMENT_REMINDER_TIMES = `${MOMENT_TIMES.slice(0, -1).join(', ')} y ${MOMENT_TIMES.slice(-1).join('')}`

/**
 * Where tapping a reminder leads when the app is closed: the report screen, or
 * the notices for the office report. An app already open is only brought forward.
 */
export const REMINDER_DESTINATIONS: Record<ReminderSlot, string> = {
  [ReminderSlot.MORNING]: '/',
  [ReminderSlot.MIDDAY]: '/',
  [ReminderSlot.AFTERNOON]: '/',
  [ReminderSlot.OFFICE]: '/avisos',
}

/** Past 9 p.m. nobody records the afternoon report: a reminder of it then is noise. */
const AFTERNOON_REMINDER_UNTIL_HOUR = 21
/** The office report is due until the day ends. */
const END_OF_DAY_HOUR = 24

/** The hour (Colombia) each reminder stops being worth showing: when its moment is over. */
const REMINDER_UNTIL_HOUR: Record<ReminderSlot, number> = {
  [ReminderSlot.MORNING]: MIDDAY_FROM_HOUR,
  [ReminderSlot.MIDDAY]: AFTERNOON_FROM_HOUR,
  [ReminderSlot.AFTERNOON]: AFTERNOON_REMINDER_UNTIL_HOUR,
  [ReminderSlot.OFFICE]: END_OF_DAY_HOUR,
}

/**
 * When the working day begins (Colombia), and with it the morning's reminder.
 * A report captured earlier is still a morning one (`momentOf`); nobody is
 * reminded of it before this hour.
 */
const WORKDAY_FROM_HOUR = 5

/** The hour (Colombia) each moment's reminder may first go out: when its moment begins. */
const REMINDER_FROM_HOUR: Record<ReportMoment, number> = {
  [ReportMoment.MORNING]: WORKDAY_FROM_HOUR,
  [ReportMoment.MIDDAY]: MIDDAY_FROM_HOUR,
  [ReportMoment.AFTERNOON]: AFTERNOON_FROM_HOUR,
}

/** Sunday, as `getUTCDay` counts it on a calendar date: no report is due. */
const SUNDAY = 0

const SECOND_MS = 1000
const HOUR_MS = 60 * 60 * SECOND_MS

/**
 * What the service worker tells an open app when one of its notifications is
 * tapped, so it shows a notice that just arrived. The value the previous
 * version used, so a page still running it hears it too.
 */
export const NOTIFICATION_OPENED_MESSAGE = 'klima-reminder-opened'

/** Per person, so the next one to pick up the phone is asked afresh. */
export const PUSH_DECLINED_STORAGE_PREFIX = 'klima:push-declined:'
/** Which subscription on this phone is the person's own. */
export const PUSH_ENDPOINT_STORAGE_PREFIX = 'klima:push-endpoint:'
/** The day this person said «Ahora no» to the offer after a report, on this phone. */
export const PUSH_OFFER_DISMISSED_STORAGE_PREFIX = 'klima:push-offer-dismissed:'
/** After «Ahora no», the offer comes back this many days later. */
const REMINDER_OFFER_PAUSE_DAYS = 7

/** «Alvaro, falta tu reporte de la mañana en 0054 · Magangué Occidente. Toca para grabarlo.» */
export function reminderMessage(
  firstName: string,
  moment: ReportMoment,
  project: ReminderProject,
): { title: string; body: string } {
  return notification(
    firstName,
    `falta tu ${REPORT_MOMENT_NAMES[moment]} en ${project.code} · ${project.name}. Toca para grabarlo.`,
  )
}

/** «Karol, hoy toca el reporte de oficina. Toca para enviarlo.» */
export function officeReminderMessage(firstName: string): { title: string; body: string } {
  return notification(firstName, 'hoy toca el reporte de oficina. Toca para enviarlo.')
}

/** Addressed by first name; without one, the sentence starts the body. */
function notification(firstName: string, sentence: string): { title: string; body: string } {
  const name = firstName.trim()
  return {
    title: APP_BRANDING.name,
    body: name ? `${name}, ${sentence}` : sentence.charAt(0).toUpperCase() + sentence.slice(1),
  }
}

/**
 * The message as the push service will take it. A long project name makes a
 * long body: it is cut, so the person still gets the reminder instead of a
 * generic one. Anything else wrong with it is a bug and throws.
 */
export function fitPushMessage(message: PushMessage): PushMessage {
  const body =
    message.body.length > PUSH_BODY_MAX
      ? `${message.body.slice(0, PUSH_BODY_MAX - 1).trimEnd()}…`
      : message.body
  return PushMessageSchema.parse({ ...message, body })
}

/**
 * The notification's tag: one per day and slot, so a second notification of
 * the same reminder replaces the first on the phone instead of adding another.
 */
export function reminderTag(date: string, slot: ReminderSlot): string {
  return `reminder:${date}:${slot}`
}

/**
 * How long the push service may keep trying a phone that is off or without
 * signal: until the reminder's moment of `date` (a day in Colombia) is over.
 * Zero once it is: such a reminder is not sent at all.
 */
export function reminderTtlSeconds(date: string, slot: ReminderSlot, now: Date): number {
  const until =
    new Date(`${date}T00:00:00${APP_UTC_OFFSET}`).getTime() + REMINDER_UNTIL_HOUR[slot] * HOUR_MS
  return Math.max(0, Math.floor((until - now.getTime()) / SECOND_MS))
}

/**
 * Whether `moment`'s reminder may go out at `now`: Monday to Saturday, once the
 * moment has begun (Colombia). A run started by hand before then would remind
 * of a report not due yet — and claim everyone's slot, so the scheduled run
 * would pass them over.
 */
export function isMomentReminderDue(moment: ReportMoment, now: Date): boolean {
  const weekday = new Date(`${todayIn(APP_TIME_ZONE, now)}T00:00:00Z`).getUTCDay()
  return weekday !== SUNDAY && hourIn(APP_TIME_ZONE, now) >= REMINDER_FROM_HOUR[moment]
}

/** One reminder per person, however many phones they have. In the order they came. */
export function groupByUser<Row extends PendingReminderRow>(
  rows: readonly Row[],
): PendingReminder<Row>[] {
  const people = new Map<string, PendingReminder<Row>>()
  for (const { subscription, ...person } of rows) {
    const known = people.get(person.userId)
    if (known) known.subscriptions.push(subscription)
    else people.set(person.userId, { ...person, subscriptions: [subscription] })
  }
  return [...people.values()]
}

/**
 * Whether to offer reminders, and whether they are on. Closing the browser's
 * prompt without answering is not a «no»: the offer stays.
 */
export function pushState(status: PushStatus): PushState {
  if (!status.supported || status.subscribed === null) return PushState.UNSUPPORTED
  if (status.permission === 'granted' && status.subscribed) return PushState.ENABLED
  if (status.permission === 'denied' || status.declined) return PushState.DECLINED
  return PushState.ASKABLE
}

/**
 * Whether to offer reminders after a report went out: they can be turned on
 * here, nobody turned them on or refused them, and the last «Ahora no» was a
 * week ago or more.
 */
export function offersReminder(state: {
  state: PushState
  dismissedOn: string | null
  today: string
}): boolean {
  if (state.state !== PushState.ASKABLE) return false
  return (
    state.dismissedOn === null ||
    addDays(state.dismissedOn, REMINDER_OFFER_PAUSE_DAYS) <= state.today
  )
}

/**
 * The VAPID public key (base64url, as `web-push` makes it) as bytes: the form
 * every browser accepts when subscribing, Safari included.
 */
export function applicationServerKey(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
}
