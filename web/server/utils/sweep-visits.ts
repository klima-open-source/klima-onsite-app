/**
 * The daily sweep of O&M visits, as the reminders robot — never the service role. `vercel.json` calls
 * `/cron/oym-sweep` at 10:30 UTC (5:30 a. m. in Bogotá): away from Solarverso's 9:00 and from the reminders'
 * 13:30, 17:30, 20:00 and 22:00, even with the hour of drift of Vercel's Hobby plan.
 *
 * Five steps, each on its own: one that fails is logged and the next still runs. Each is safe to run twice the
 * same day — the database adds only what is missing, and every message is claimed before it is posted and
 * recorded once — and each is bounded per run: a cap reached is logged, and what is left waits for the next run.
 *   1. Closes, `automatico`, the visits left open 12 h (at least(12 h, the next visit's opening)).
 *   2. Evaluates the visits whose closing reached the server in the last 7 days — the rules of time (`sin_reporte`
 *      2 h after the closing ARRIVED, never for one that closed by itself; `sin_cerrar`) and, once a visit is
 *      complete, the rest — and the farms' rules (a changed point, a doubtful one); then posts the `alta` and
 *      `media` alerts not posted yet to the auditors' private channel.
 *   3. Publishes, as text only, the closed visits nobody published, in their farms' threads (the files are the
 *      technician's own publish's: the robot cannot read them). A thread that refuses the bot is recorded, its
 *      farm's visits wait a backoff, and the run pages on past it: it never holds the line for the others.
 *   4. Checks the record from the last head it published, and publishes today's head in the private channel:
 *      the copy outside the database that shows a chain rewritten whole.
 *   5. Posts yesterday's summary (a Bogotá day) to the private channel, with its low alerts by rule.
 * Without a private channel the alerts are still evaluated and stored, nothing is posted, and that is logged once.
 * Nothing here reaches a technician, and nothing about alerts goes to a farm's thread.
 */
import type { H3Event } from 'h3'
import { APP_TIME_ZONE } from '~/config/app'
import { logger } from '~/core/logger'
import { formatDaySummary, formatLedgerHead } from '~/features/visits/alerts'
import { addDays, todayIn } from '~/utils/date'
import {
  claimPosts,
  closeStaleVisits,
  daySummary,
  evaluateFarmAlerts,
  evaluateVisitAlerts,
  lastPublishedHead,
  recordDaySummaryPost,
  recordLedgerHeadPost,
  recordThreadRefusal,
  unpostedAlerts,
  verifyLedgerSince,
  visitsToEvaluate,
} from '~~/server/utils/alerts-repository'
import { publishVisitText, VisitPublishOutcome } from '~~/server/utils/publish-visit'
import { botSession, endBotSession } from '~~/server/utils/reminder-bot'
import { deliverAlerts, postClaimed, securityChannelOf } from '~~/server/utils/visit-alerts'
import { visitsToPublish } from '~~/server/utils/visits-repository'

/** The logger's scope: which step failed, never what a visit says. */
const SCOPE = 'oym-sweep'

/** Per run: the visits evaluated again, the alerts posted, the visits published, the links of the record checked. */
const MAX_VISITS_TO_EVALUATE = 300
const MAX_ALERTS_TO_POST = 50
const MAX_VISITS_TO_PUBLISH = 50
/** Pages of unpublished visits one run goes through, past the farms whose thread refused the bot. */
const MAX_PUBLISH_PAGES = 3
const MAX_LEDGER_LINKS = 5000
/** The database's own cap on the technicians whose stale visits one run closes (OM_SWEEP_MAX_TECHNICIANS). */
const MAX_TECHNICIANS_TO_CLOSE = 200

/** What one run did. Never who, never what. */
export interface SweepOutcome {
  closed: number
  evaluated: number
  posted: number
  published: number
  headPosted: boolean
  summaryPosted: boolean
}

/** The keys of the day's two messages: their claims and their nonces. */
const headKey = (day: string) => `om-registro:${day}`
const summaryKey = (day: string) => `om-resumen:${day}`

function logCap(what: string, cap: number): void {
  logger.error(
    SCOPE,
    new Error(`The sweep reached its cap of ${cap} ${what}: the rest waits for the next run`),
  )
}

/** One step, on its own: a failure is logged and the sweep goes on. */
async function step(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (err) {
    logger.error(SCOPE, err)
  }
}

/**
 * Posts one message of the day once: claimed first (another run, or an earlier one today, already has it: false),
 * and recorded once (`postClaimed`: a message a dead run already posted is only recorded; one that fails to post is
 * given back for the next run).
 */
async function postOnce(
  event: H3Event,
  token: string,
  channelId: string,
  key: string,
  content: () => Promise<string>,
  record: (messageId: string) => Promise<string>,
): Promise<boolean> {
  const [claim] = await claimPosts(event, token, [key], channelId)
  if (claim === undefined) return false
  await postClaimed(event, token, channelId, claim, content, record)
  return true
}

/**
 * The closed visits nobody published, as text, page after page. A farm whose thread refuses the bot is recorded
 * (its visits wait a backoff in the database, and auditors see it) and skipped for the rest of the run, so that it
 * never holds the line for the others; a page that brings nothing new ends it. How many went out.
 */
async function publishUnpublished(event: H3Event, token: string): Promise<number> {
  let published = 0
  const refused = new Set<string>()
  for (let page = 0; page < MAX_PUBLISH_PAGES; page++) {
    const visits = await visitsToPublish(event, token, MAX_VISITS_TO_PUBLISH)
    let progress = false
    for (const visit of visits) {
      const farm = visit.visit.projectId
      if (refused.has(farm)) continue
      try {
        const { outcome, refusal } = await publishVisitText(event, token, visit)
        if (outcome === VisitPublishOutcome.PUBLISHED) {
          published += 1
          progress = true
        }
        if (refusal !== null && visit.farm.discordThreadId !== null) {
          refused.add(farm)
          progress = true
          await recordThreadRefusal(event, token, farm, visit.farm.discordThreadId, refusal)
        }
      } catch (err) {
        logger.error(SCOPE, err)
      }
    }
    if (visits.length < MAX_VISITS_TO_PUBLISH || !progress) return published
  }
  logCap('pages of visits to publish', MAX_PUBLISH_PAGES)
  return published
}

export async function sweepVisits(event: H3Event, now: Date): Promise<SweepOutcome> {
  const outcome: SweepOutcome = {
    closed: 0,
    evaluated: 0,
    posted: 0,
    published: 0,
    headPosted: false,
    summaryPosted: false,
  }
  const today = todayIn(APP_TIME_ZONE, now)
  const channelId = securityChannelOf(event)
  if (channelId === null) {
    logger.error(
      SCOPE,
      new Error(
        'No private channel is configured: alerts are evaluated and stored, and nothing is posted',
      ),
    )
  }

  // Without the robot there is nothing to do: the run fails, and tomorrow's tries again.
  const token = await botSession(event)
  try {
    await step(async () => {
      const { closed, capped } = await closeStaleVisits(event, token)
      outcome.closed = closed
      if (capped) logCap('technicians with visits left open', MAX_TECHNICIANS_TO_CLOSE)
    })

    await step(async () => {
      const visits = await visitsToEvaluate(event, token, MAX_VISITS_TO_EVALUATE)
      if (visits.length >= MAX_VISITS_TO_EVALUATE)
        logCap('visits to evaluate', MAX_VISITS_TO_EVALUATE)
      for (const visitId of visits) {
        try {
          await evaluateVisitAlerts(event, token, visitId)
          outcome.evaluated += 1
        } catch (err) {
          logger.error(SCOPE, err)
        }
      }
      const { skipped } = await evaluateFarmAlerts(event, token)
      if (skipped > 0) {
        logger.error(
          SCOPE,
          new Error(
            `The farm pass left out ${skipped} point(s) or farm(s): see the database's warnings`,
          ),
        )
      }
    })

    await step(async () => {
      if (channelId === null) return
      const alerts = await unpostedAlerts(event, token, MAX_ALERTS_TO_POST)
      if (alerts.length >= MAX_ALERTS_TO_POST) logCap('alerts to post', MAX_ALERTS_TO_POST)
      outcome.posted = await deliverAlerts(event, token, channelId, alerts)
    })

    await step(async () => {
      outcome.published = await publishUnpublished(event, token)
    })

    await step(async () => {
      const head = await lastPublishedHead(event, token)
      const check = await verifyLedgerSince(event, token, head, MAX_LEDGER_LINKS)
      if (!check.ok) {
        logger.error(
          SCOPE,
          new Error(
            `The O&M record does not verify (broken at ${check.brokenAt ?? '-'}, unlinked ${check.unlinked ?? '-'})`,
          ),
        )
      }
      // With no head ever published, every run starts at the first link again and stops at its cap.
      if (head === null && !check.complete) {
        logger.error(
          SCOPE,
          new Error(
            `The check of the O&M record is stuck at its first ${MAX_LEDGER_LINKS} links: no head has been published yet`,
          ),
        )
      }
      if (channelId === null) return
      outcome.headPosted = await postOnce(
        event,
        token,
        channelId,
        headKey(today),
        async () => formatLedgerHead(today, check, head?.seq ?? null),
        (messageId) => recordLedgerHeadPost(event, token, today, messageId, check),
      )
    })

    await step(async () => {
      if (channelId === null) return
      const yesterday = addDays(today, -1)
      outcome.summaryPosted = await postOnce(
        event,
        token,
        channelId,
        summaryKey(yesterday),
        async () => {
          const { counts, lows } = await daySummary(event, token, yesterday)
          return formatDaySummary(yesterday, counts, lows)
        },
        (messageId) => recordDaySummaryPost(event, token, yesterday, messageId),
      )
    })
  } finally {
    await endBotSession(event, token)
  }
  return outcome
}
