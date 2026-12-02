/**
 * The alerts of a visit, told to the auditors in their private channel (`#oym-seguridad`, at most three
 * people) — never to the technician, never to the farm's thread. An alert is a question, not an accusation.
 *
 * As the reminders robot: the database evaluates the visit (`evaluate_visit_alerts`) and hands back its `alta`
 * and `media` alerts not posted yet; each is claimed before it is posted (two runs at once never post it
 * twice), posted with the key `om-alert:<id>` (a retry within Discord's window gets the same message back),
 * recorded (the first message recorded stays; a stray is deleted) or, when the post fails, given back for the
 * next run. `baja` ones wait for the day's summary. Test farms are evaluated and never handed back.
 *
 * NEVER IN THE WAY. `checkVisitAlerts` runs after the technician's request answered (`event.waitUntil`), never
 * throws, and nothing about it shows in the answer, its timing or its errors: a failure is logged and the daily
 * sweep evaluates and posts again. Without a private channel configured, the alerts are still stored and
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
  recordAlertPost,
  releasePosts,
} from '~~/server/utils/alerts-repository'
import { deleteMessage, isDiscordConfigured, postToThread } from '~~/server/utils/discord'
import { withRobot } from '~~/server/utils/robot-session'

/** The logger's scope for the alerts: what failed, never what a visit says. */
const ALERTS_SCOPE = 'oym-alerts'

/** The key of an alert's message: its claim and its nonce. Namespaced, like `visit:<id>`. */
const alertKey = (alertId: string) => `om-alert:${alertId}`

/** The auditors' private channel, when it and the bot are configured; null otherwise, and nothing is posted. */
export function securityChannelOf(event: H3Event): string | null {
  const { discordSecurityChannelId } = useRuntimeConfig(event)
  return discordSecurityChannelId !== '' && isDiscordConfigured(event)
    ? discordSecurityChannelId
    : null
}

/**
 * Posts each alert once to the private channel, as the robot (`token`): claimed first, given back when its post
 * fails. How many went out. Never throws: every failure is logged, and the next run tries again.
 */
export async function deliverAlerts(
  event: H3Event,
  token: string,
  channelId: string,
  alerts: readonly RaisedAlert[],
): Promise<number> {
  if (alerts.length === 0) return 0

  let claimed: Set<string>
  try {
    claimed = new Set(
      await claimPosts(
        event,
        token,
        alerts.map((alert) => alertKey(alert.alertId)),
      ),
    )
  } catch (err) {
    logger.error(ALERTS_SCOPE, err)
    return 0
  }

  let posted = 0
  for (const alert of alerts) {
    const key = alertKey(alert.alertId)
    if (!claimed.has(key)) continue
    try {
      const sent = await postToThread(
        event,
        channelId,
        formatAlertMessage(alert, APP_BRANDING.name),
        [],
        key,
      )
      // The first one recorded stays: if it is not this one, this one is the stray.
      const stored = await recordAlertPost(event, token, alert.alertId, sent.id)
      if (stored !== sent.id) await deleteMessage(event, channelId, sent.id)
      posted += 1
    } catch (err) {
      logger.error(ALERTS_SCOPE, err)
      await releasePosts(event, token, [key]).catch((fault: unknown) =>
        logger.error(ALERTS_SCOPE, fault),
      )
    }
  }
  return posted
}

/**
 * As the robot: evaluates the visit, and posts its new `alta` and `media` alerts to the private channel. Called
 * when a visit opens and when it is published, after the answer went out. Never throws, and its session is
 * always closed.
 */
export async function checkVisitAlerts(event: H3Event, visitId: string): Promise<void> {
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
