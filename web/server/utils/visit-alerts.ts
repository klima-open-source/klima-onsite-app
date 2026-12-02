/**
 * The alerts of a visit, told to the auditors in their private channel (`#oym-seguridad`, at most three
 * people) — never to the technician, never to the farm's thread. An alert is a question, not an accusation.
 *
 * As the reminders robot: the database evaluates the visit (`evaluate_visit_alerts`) and hands back its `alta`
 * and `media` alerts not posted yet; each is claimed for the private channel before it is posted (two runs at
 * once — the technician's request and the sweep — never post it twice), posted with the key `om-alert:<id>` (a
 * retry within Discord's window gets the same message back), its message kept on the claim, and recorded (the
 * first message recorded stays; a stray is deleted). Only a post that FAILED is given back for the next run: one
 * that went out and could not be recorded keeps its claim and its message, and the next run records it instead of
 * posting it again. `baja` ones wait for the day's summary. Test farms are evaluated and never handed back.
 *
 * NEVER IN THE WAY, AND NEVER TELLING. The technician's request (opening or publishing a visit) awaits
 * `checkVisitAlerts`, which never throws and always takes exactly `ALERTS_REQUEST_BUDGET_MS`: as long when there is
 * nothing to post as when there is, so that neither the answer, its errors nor its time says an alert exists. Work
 * that outlasts the budget goes on unawaited (the platform may stop it) and the daily sweep evaluates and posts
 * again; nothing relies on `event.waitUntil`. Without a private channel configured, the alerts are still stored and
 * nothing is posted.
 */
import type { H3Event } from 'h3'
import type { RaisedAlert } from '~/features/visits/alerts'
import { APP_BRANDING } from '~/config/app'
import { logger } from '~/core/logger'
import { formatAlertMessage } from '~/features/visits/alerts'
import {
  claimPosts,
  evaluateVisitAlerts,
  notePost,
  recordAlertPost,
  releasePosts,
} from '~~/server/utils/alerts-repository'
import { deleteMessage, isDiscordConfigured, postToThread } from '~~/server/utils/discord'
import { withRobot } from '~~/server/utils/robot-session'

/** The logger's scope for the alerts: what failed, never what a visit says. */
const ALERTS_SCOPE = 'oym-alerts'

/**
 * How long a technician's request waits for its alerts: always this long, alerts or not (its time says nothing),
 * and never longer (what is left, the sweep finishes). A robot sign-in, an evaluation and a post fit in it.
 */
const ALERTS_REQUEST_BUDGET_MS = 1_500

/** The key of an alert's message: its claim and its nonce. Namespaced, like `visit:<id>`. */
const alertKey = (alertId: string) => `om-alert:${alertId}`

/** The auditors' private channel, when it and the bot are configured; null otherwise, and nothing is posted. */
export function securityChannelOf(event: H3Event): string | null {
  const { discordSecurityChannelId } = useRuntimeConfig(event)
  return discordSecurityChannelId !== '' && isDiscordConfigured(event)
    ? discordSecurityChannelId
    : null
}

/** A post claimed for the private channel, and the message it already went out as, if a run died before recording it. */
export interface ClaimedPost {
  key: string
  messageId: string | null
}

/**
 * Posts one claimed message to the private channel once, and records it. A message already posted (on its claim) is
 * only recorded. A post that fails gives its claim back and throws; once posted, its message is kept on the claim
 * before it is recorded, so that a failure after that keeps the claim and the next run records it, never posts it
 * twice. A stray (the record kept another message) is deleted.
 */
export async function postClaimed(
  event: H3Event,
  token: string,
  channelId: string,
  claim: ClaimedPost,
  content: () => Promise<string>,
  record: (messageId: string) => Promise<string>,
): Promise<void> {
  let messageId = claim.messageId
  if (messageId === null) {
    try {
      messageId = (await postToThread(event, channelId, await content(), [], claim.key)).id
    } catch (err) {
      await releasePosts(event, token, [claim.key]).catch((fault: unknown) =>
        logger.error(ALERTS_SCOPE, fault),
      )
      throw err
    }
    await notePost(event, token, claim.key, messageId)
  }
  // The first one recorded stays: if it is not this one, this one is the stray.
  const stored = await record(messageId)
  if (stored !== messageId) await deleteMessage(event, channelId, messageId)
}

/**
 * Posts each alert once to the private channel, as the robot (`token`). How many were recorded as posted. Never
 * throws: every failure is logged, and the next run tries again.
 */
export async function deliverAlerts(
  event: H3Event,
  token: string,
  channelId: string,
  alerts: readonly RaisedAlert[],
): Promise<number> {
  if (alerts.length === 0) return 0

  let claimed: Map<string, ClaimedPost>
  try {
    const claims = await claimPosts(
      event,
      token,
      alerts.map((alert) => alertKey(alert.alertId)),
      channelId,
    )
    claimed = new Map(claims.map((claim) => [claim.key, claim]))
  } catch (err) {
    logger.error(ALERTS_SCOPE, err)
    return 0
  }

  let posted = 0
  for (const alert of alerts) {
    const claim = claimed.get(alertKey(alert.alertId))
    if (claim === undefined) continue
    try {
      await postClaimed(
        event,
        token,
        channelId,
        claim,
        async () => formatAlertMessage(alert, APP_BRANDING.name),
        (messageId) => recordAlertPost(event, token, alert.alertId, messageId),
      )
      posted += 1
    } catch (err) {
      logger.error(ALERTS_SCOPE, err)
    }
  }
  return posted
}

/** As the robot: evaluates the visit, and posts its new `alta` and `media` alerts. Never throws; the session is always closed. */
async function evaluateAndPost(event: H3Event, visitId: string): Promise<void> {
  try {
    await withRobot(event, ALERTS_SCOPE, async (robot) => {
      const token = await robot.token()
      if (token === null) return
      const alerts = await evaluateVisitAlerts(event, token, visitId)
      const channelId = securityChannelOf(event)
      if (channelId === null) {
        if (alerts.length > 0) {
          logger.error(
            ALERTS_SCOPE,
            new Error(
              `${alerts.length} alert(s) stored and not posted: no private channel is configured`,
            ),
          )
        }
        return
      }
      await deliverAlerts(event, token, channelId, alerts)
    })
  } catch (err) {
    logger.error(ALERTS_SCOPE, err)
  }
}

/**
 * The alerts of a visit, inside the technician's request (when it opens and when it is published): evaluated and
 * posted within `ALERTS_REQUEST_BUDGET_MS`, and the request always waits exactly that long. Never throws.
 */
export async function checkVisitAlerts(event: H3Event, visitId: string): Promise<void> {
  let finished = false
  void evaluateAndPost(event, visitId).finally(() => {
    finished = true
  })
  await new Promise<void>((resolve) => setTimeout(resolve, ALERTS_REQUEST_BUDGET_MS))
  if (!finished) {
    logger.error(
      ALERTS_SCOPE,
      new Error(
        `The alerts of a visit took longer than ${ALERTS_REQUEST_BUDGET_MS} ms: the sweep will finish them`,
      ),
    )
  }
}
