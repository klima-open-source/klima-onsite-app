/**
 * Reminds whoever has not sent a report that is due: each moment's report to
 * the people who work on a project, and the office report to the project
 * engineers and regional leaders on its days. One notification per person, to
 * each phone they turned reminders on in. Run by the scheduled jobs, as the
 * reminders robot.
 *
 * Safe to run twice, even at the same time: each person is claimed in the
 * database before any push goes out, and a run only pushes to the people it
 * claimed — another run finds them taken. Someone no push reached is given
 * back, so a later run tries them again. Every notification of the same day
 * and slot carries the same tag, so one that still arrives twice replaces the
 * first on the phone. And none is worth delivering once its moment is over: the
 * push service drops it then, and a run that starts later sends nothing. Nor
 * before it begins, or on a Sunday: a run then — only ever by hand — sends
 * nothing and claims nobody.
 */
import type { H3Event } from 'h3'
import type {
  PendingMomentReminderRow,
  PendingReminder,
  PendingReminderRow,
  ReportMoment,
} from '~/features/reports/types'
import type { PushTarget } from '~/features/reports/schemas'
import { APP_TIME_ZONE } from '~/config/app'
import { logger } from '~/core/logger'
import { isOfficeReportDay } from '~/features/notices/notices'
import {
  fitPushMessage,
  groupByUser,
  isMomentReminderDue,
  MOMENT_SLOTS,
  officeReminderMessage,
  REMINDER_DESTINATIONS,
  reminderMessage,
  ReminderSlot,
  reminderTag,
  reminderTtlSeconds,
} from '~/features/reports/reminders'
import { todayIn } from '~/utils/date'
import { apiError } from '~~/server/utils/api-error'
import { botSession, endBotSession } from '~~/server/utils/reminder-bot'
import {
  claimReminderSlots,
  forgetPushSubscription,
  pendingMomentReminders,
  pendingOfficeReminders,
  releaseReminderSlots,
} from '~~/server/utils/reports-repository'
import { isPushConfigured, PushResult, sendPush } from '~~/server/utils/web-push'

/** How many pushes went out, how many phones were gone, how many failed. Never who. */
type ReminderTally = Record<PushResult, number>

/** One kind of reminder: who is pending for it, and what it says to each of them. */
interface Reminder<Row extends PendingReminderRow> {
  slot: ReminderSlot
  pending: (token: string, date: string) => Promise<Row[]>
  message: (person: PendingReminder<Row>) => { title: string; body: string }
}

/** The day's reminder of `moment`'s report. Not on a Sunday, nor before the moment has begun. */
export async function sendReminders(event: H3Event, moment: ReportMoment): Promise<ReminderTally> {
  if (!isMomentReminderDue(moment, new Date())) return tally([])

  return remind<PendingMomentReminderRow>(event, {
    slot: MOMENT_SLOTS[moment],
    pending: (token, date) => pendingMomentReminders(event, token, date, moment),
    message: (person) => reminderMessage(person.firstName, moment, person.project),
  })
}

/** The office report's reminder. Only on its days, Colombian time; on any other, nothing. */
export async function sendOfficeReminders(event: H3Event): Promise<ReminderTally> {
  if (!isOfficeReportDay(todayIn(APP_TIME_ZONE))) return tally([])

  return remind<PendingReminderRow>(event, {
    slot: ReminderSlot.OFFICE,
    pending: (token, date) => pendingOfficeReminders(event, token, date),
    message: (person) => officeReminderMessage(person.firstName),
  })
}

async function remind<Row extends PendingReminderRow>(
  event: H3Event,
  reminder: Reminder<Row>,
): Promise<ReminderTally> {
  if (!isPushConfigured(event)) {
    throw apiError('SERVER_ERROR', 'Faltan las llaves de las notificaciones.')
  }

  const now = new Date()
  const date = todayIn(APP_TIME_ZONE, now)
  const ttlSeconds = reminderTtlSeconds(date, reminder.slot, now)
  // Its moment is over: a reminder now would arrive after the fact.
  if (ttlSeconds === 0) return tally([])

  const token = await botSession(event)
  try {
    return await deliver(event, token, date, ttlSeconds, reminder)
  } finally {
    await endBotSession(event, token)
  }
}

async function deliver<Row extends PendingReminderRow>(
  event: H3Event,
  token: string,
  date: string,
  ttlSeconds: number,
  reminder: Reminder<Row>,
): Promise<ReminderTally> {
  const pending = groupByUser(await reminder.pending(token, date))

  const claimed = new Set(
    pending.length > 0
      ? await claimReminderSlots(
          event,
          token,
          date,
          reminder.slot,
          pending.map(({ userId }) => userId),
        )
      : [],
  )
  const tag = reminderTag(date, reminder.slot)
  const url = REMINDER_DESTINATIONS[reminder.slot]

  const people = await Promise.all(
    pending
      .filter(({ userId }) => claimed.has(userId))
      .map(async (person) => {
        const message = fitPushMessage({ ...reminder.message(person), url, tag })
        const pushes = await Promise.all(
          person.subscriptions.map(async (subscription) => ({
            subscription,
            result: await sendPush(event, subscription, message, ttlSeconds),
          })),
        )
        return { userId: person.userId, pushes }
      }),
  )

  const unreached = people
    .filter(({ pushes }) => !pushes.some(({ result }) => result === PushResult.SENT))
    .map(({ userId }) => userId)
  if (unreached.length > 0) await release(event, token, date, reminder.slot, unreached)

  const pushes = people.flatMap((person) => person.pushes)
  await forgetGone(
    event,
    token,
    pushes
      .filter(({ result }) => result === PushResult.GONE)
      .map(({ subscription }) => subscription),
  )

  return tally(pushes.map(({ result }) => result))
}

function tally(results: readonly PushResult[]): ReminderTally {
  return {
    [PushResult.SENT]: results.filter((result) => result === PushResult.SENT).length,
    [PushResult.GONE]: results.filter((result) => result === PushResult.GONE).length,
    [PushResult.FAILED]: results.filter((result) => result === PushResult.FAILED).length,
  }
}

/**
 * Gives back the people no push reached. If this fails they stay claimed and
 * miss this reminder: logged, never in the way of the rest.
 */
async function release(
  event: H3Event,
  token: string,
  date: string,
  slot: ReminderSlot,
  userIds: string[],
): Promise<void> {
  try {
    await releaseReminderSlots(event, token, date, slot, userIds)
  } catch (err) {
    logger.error('reminders', err)
  }
}

/**
 * Drops the phones the push service gave up on. Never in the way of the rest:
 * one that cannot be forgotten now is met, and forgotten, next time.
 */
async function forgetGone(event: H3Event, token: string, gone: PushTarget[]): Promise<void> {
  for (const subscription of gone) {
    try {
      await forgetPushSubscription(event, subscription.endpoint, token)
    } catch (err) {
      logger.error('reminders', err)
    }
  }
}
