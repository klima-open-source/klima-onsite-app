/**
 * Reminders on this phone: whether to offer them, and turning them on and off.
 * One subscription per phone and person carries every reminder they are owed:
 * the reports of their project, and the office report for whoever owes it.
 *
 * Kept per person: «Ahora no», and which subscription on the phone is theirs.
 * The next person to sign in on the same phone is asked afresh, and is never
 * shown as reminded on someone else's subscription.
 */
import { useLocalStorage } from '@vueuse/core'
import { logger } from '~/core/logger'
import {
  applicationServerKey,
  PUSH_DECLINED_STORAGE_PREFIX,
  PUSH_ENDPOINT_STORAGE_PREFIX,
  PUSH_OFFER_DISMISSED_STORAGE_PREFIX,
  pushState,
} from '~/features/reports/reminders'
import { PushSubscriptionSchema } from '~/features/reports/schemas'
import { PushService } from '~/features/reports/services/push'

/** Push can reach this browser. On an iPhone, Safari allows it only to an installed app. */
function canReceivePush(publicKey: string): boolean {
  if (!import.meta.client || !publicKey) return false
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    return false
  }
  return !isAppleMobile(navigator) || isStandalone()
}

export function usePushReminders() {
  const { user } = useAuth()
  const { vapidPublicKey } = useRuntimeConfig().public
  const key = (prefix: string) => `${prefix}${user.value?.id ?? ''}`

  const declined = useLocalStorage<boolean>(() => key(PUSH_DECLINED_STORAGE_PREFIX), false, {
    initOnMounted: true,
  })
  /** The subscription this person saved from this phone. */
  const ownEndpoint = useLocalStorage<string | null>(
    () => key(PUSH_ENDPOINT_STORAGE_PREFIX),
    null,
    {
      initOnMounted: true,
    },
  )

  /** The day the offer after a report got «Ahora no» (`offersReminder`). */
  const offerDismissedOn = useLocalStorage<string | null>(
    () => key(PUSH_OFFER_DISMISSED_STORAGE_PREFIX),
    null,
    { initOnMounted: true },
  )

  const supported = canReceivePush(vapidPublicKey)
  // Shared by every screen that asks — the menu and the offer after a report —
  // so turning reminders on in one shows at once in the other.
  const permission = useState<NotificationPermission>('push:permission', () => 'default')
  /** The phone's current subscription: undefined until the phone answers, null when there is none. */
  const phoneEndpoint = useState<string | null | undefined>('push:phone-endpoint', () => undefined)
  /** Whose saved subscription was checked against the phone's since the app opened. */
  const renewalCheckedFor = useState<string | null>('push:renewal-checked-for', () => null)
  // The browser is the one that knows: read it again on every use.
  if (supported) permission.value = Notification.permission
  const service = new PushService()

  async function readPhone(): Promise<void> {
    const registration = await navigator.serviceWorker.getRegistration()
    // No worker running yet (the very first visit, or development): nothing could arrive.
    if (!registration?.active) return
    const subscription = await registration.pushManager.getSubscription()
    phoneEndpoint.value = subscription?.endpoint ?? null
    if (subscription) await keepRenewed(subscription)
  }

  /**
   * The browser may renew a phone's subscription on its own. The service
   * worker passes the new one on when it does; when that did not get through,
   * this does, once per opening: this person turned reminders on here and
   * never off (signing out turns them off), yet the phone's subscription is not
   * the one they saved. Whoever else turned them on here since would have
   * cleared this person's record (`enable`).
   */
  async function keepRenewed(subscription: PushSubscription): Promise<void> {
    const userId = user.value?.id
    const saved = ownEndpoint.value
    if (!userId || renewalCheckedFor.value === userId) return
    if (permission.value !== 'granted' || saved === null || saved === subscription.endpoint) return

    renewalCheckedFor.value = userId
    await service.save(PushSubscriptionSchema.parse(subscription.toJSON()))
    ownEndpoint.value = subscription.endpoint
    await service.remove(saved).catch((err: unknown) => logger.error('push', err))
  }

  // Once mounted: which subscription is this person's is read from storage then.
  onMounted(() => {
    if (supported) readPhone().catch((err: unknown) => logger.error('push', err))
  })

  const state = computed(() =>
    pushState({
      supported,
      permission: permission.value,
      subscribed:
        phoneEndpoint.value === undefined
          ? null
          : phoneEndpoint.value !== null && phoneEndpoint.value === ownEndpoint.value,
      declined: declined.value,
    }),
  )

  /**
   * Asks the browser, subscribes this phone afresh and saves it for this
   * person. Call it from a tap: Safari only asks in answer to one. Throws when
   * the subscription could not be saved, and the offer stays.
   */
  async function enable(): Promise<void> {
    if (!supported || !user.value) return
    const userId = user.value.id

    permission.value = await Notification.requestPermission()
    if (permission.value !== 'granted') return

    const registration = await navigator.serviceWorker.ready
    // Never the one already on the phone: it may be someone else's.
    await (await registration.pushManager.getSubscription())?.unsubscribe()
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(vapidPublicKey),
    })
    phoneEndpoint.value = subscription.endpoint

    const target = PushSubscriptionSchema.parse(subscription.toJSON())
    await service.save(target)
    forgetOtherOwners(userId)
    ownEndpoint.value = target.endpoint
  }

  /**
   * The subscription on this phone is this person's now: whoever turned
   * reminders on here before them no longer has one, and must not have it
   * re-sent in their name when they sign in again (`keepRenewed`).
   */
  function forgetOtherOwners(userId: string): void {
    const own = `${PUSH_ENDPOINT_STORAGE_PREFIX}${userId}`
    for (const storageKey of Object.keys(localStorage)) {
      if (storageKey.startsWith(PUSH_ENDPOINT_STORAGE_PREFIX) && storageKey !== own) {
        localStorage.removeItem(storageKey)
      }
    }
  }

  /**
   * Stops reminders on this phone, for whoever it was reminding. Never throws:
   * without signal the server keeps the subscription until the push service
   * reports it gone, and the robot forgets it then.
   */
  async function disable(): Promise<void> {
    if (!supported) return
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        await service
          .remove(subscription.endpoint)
          .catch((err: unknown) => logger.error('push', err))
        await subscription.unsubscribe()
        phoneEndpoint.value = null
      }
    } catch (err) {
      logger.error('push', err)
    }
    ownEndpoint.value = null
  }

  return {
    state,
    enable,
    disable,
    offerDismissedOn: readonly(offerDismissedOn),
    /** «Ahora no» to the offer after a report: asked again a week later. */
    dismissOffer: (today: string) => (offerDismissedOn.value = today),
  }
}
