/**
 * Web Push: a notification to one browser, through its push service (Google's
 * for Chrome, Apple's for Safari), encrypted for that browser and signed with
 * the app's VAPID key. The only file that knows the `web-push` library.
 *
 * A subscription's endpoint and keys are enough to reach that phone, so they
 * are never logged — not even inside an error, which is why the library's own
 * errors (they carry the endpoint) are never passed to the logger.
 */
import type { H3Event } from 'h3'
import type { PushMessage, PushTarget } from '~/features/reports/schemas'
import { sendNotification, WebPushError } from 'web-push'
import { logger } from '~/core/logger'

export enum PushResult {
  SENT = 'sent',
  /** The push service forgot this subscription (revoked or expired): it will never work again. */
  GONE = 'gone',
  /** Worth another try some other day; the subscription is kept. */
  FAILED = 'failed',
}

/** What push services answer for a subscription that no longer exists. */
const GONE_STATUSES: readonly number[] = [404, 410]

/**
 * How long the push service keeps trying a phone that is off or out of signal,
 * unless the caller says otherwise (a reminder: until its moment is over). A
 * notification that arrives hours late is wrong more often than it is useful.
 */
const PUSH_TTL_SECONDS = 3 * 60 * 60

const PUSH_TIMEOUT_MS = 10_000

/** Without the VAPID keys no push service accepts a notification from this app. */
export function isPushConfigured(event: H3Event): boolean {
  const config = useRuntimeConfig(event)
  return Boolean(config.vapidPrivateKey && config.public.vapidPublicKey)
}

export async function sendPush(
  event: H3Event,
  subscription: PushTarget,
  message: PushMessage,
  ttlSeconds: number = PUSH_TTL_SECONDS,
): Promise<PushResult> {
  const config = useRuntimeConfig(event)

  try {
    await sendNotification(subscription, JSON.stringify(message), {
      vapidDetails: {
        subject: config.vapidSubject,
        publicKey: config.public.vapidPublicKey,
        privateKey: config.vapidPrivateKey,
      },
      TTL: ttlSeconds,
      // Delivered at once even to a phone saving battery: it is about now.
      urgency: 'high',
      timeout: PUSH_TIMEOUT_MS,
    })
    return PushResult.SENT
  } catch (err) {
    if (err instanceof WebPushError && GONE_STATUSES.includes(err.statusCode)) {
      return PushResult.GONE
    }
    logger.error(
      'push',
      new Error(
        err instanceof WebPushError
          ? `The push service answered ${err.statusCode}.`
          : `The push could not be sent: ${err instanceof Error ? err.message : 'unknown error'}.`,
      ),
    )
    return PushResult.FAILED
  }
}
