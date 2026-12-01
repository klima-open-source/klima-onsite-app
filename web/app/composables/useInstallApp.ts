/**
 * Installing the app on this phone: which way it can be done here, and doing it.
 *
 * Client-only: it reads the device. The browser's offer and its "installed"
 * are caught by `plugins/outbox.client.ts` (`keepPrompt`, `rememberInstalled`),
 * because Chrome makes its offer once per visit, before any screen asks for it.
 */
import type { InstallPromptEvent } from '~/features/install/types'
import { useLocalStorage } from '@vueuse/core'
import { markRaw } from 'vue'
import { logger } from '~/core/logger'
import {
  INSTALL_DISMISSED_STORAGE_KEY,
  INSTALLED_HERE_STORAGE_KEY,
  installBrowserOf,
  installModeOf,
} from '~/features/install/install'
import { InstallBrowser, InstallMode } from '~/features/install/types'
import { UsageEvent } from '~/features/usage/events'

export function useInstallApp() {
  // Kept raw: a reactive proxy around the event breaks `prompt()`.
  const prompt = useState<InstallPromptEvent | null>('install:prompt', () => null)
  /** Installed during this visit: the tab is still a tab, so the card says where the app went. */
  const justInstalled = useState('install:just-installed', () => false)
  const installedHere = useLocalStorage<boolean>(INSTALLED_HERE_STORAGE_KEY, false)
  /** The day of the last «Ahora no». */
  const dismissedOn = useLocalStorage<string | null>(INSTALL_DISMISSED_STORAGE_KEY, null)
  /** Kept current: a «Ahora no» from yesterday must not hide the card in an app left open overnight. */
  const today = useToday()
  const { track } = useUsage()

  // What the device is does not change while the page is open.
  const device = import.meta.client
    ? {
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
        standalone: isStandalone(),
        hasWakeLock: 'wakeLock' in navigator,
      }
    : null

  const mode = computed<InstallMode>(() =>
    device
      ? installModeOf({
          ...device,
          hasPrompt: prompt.value !== null,
          installedHere: installedHere.value,
        })
      : // No device on the server: nothing to offer.
        InstallMode.DESKTOP,
  )

  const isDismissedToday = computed(() => dismissedOn.value === today.value)

  /** Chrome's offer, caught from `beforeinstallprompt`. */
  function keepPrompt(event: Event): void {
    // Stops Chrome's own mini-bar; the card makes the offer instead.
    event.preventDefault()
    prompt.value = markRaw(event as InstallPromptEvent)
    // Chrome offers only while the app is not on the phone: it was removed since.
    installedHere.value = false
  }

  /** The browser finished installing (`appinstalled`), from the card or from its own menu. */
  function rememberInstalled(): void {
    // Spent: Chrome never takes an offer back once the app is on the phone.
    prompt.value = null
    installedHere.value = true
    justInstalled.value = true
    track(UsageEvent.APP_INSTALLED, {})
  }

  /** Opens the phone's own install dialog. Resolves to whether the person accepted. */
  async function install(): Promise<boolean> {
    const offer = prompt.value
    if (!offer) return false
    // An offer can be shown only once.
    prompt.value = null
    try {
      await offer.prompt()
      const { outcome } = await offer.userChoice
      if (outcome !== 'accepted') return false
      track(UsageEvent.INSTALL_ACCEPTED, {})
    } catch (err) {
      // The menu steps show instead: the offer is gone either way.
      logger.error('install', err)
      return false
    }
    // Said now: `appinstalled` arrives only once the phone has finished, seconds later.
    installedHere.value = true
    justInstalled.value = true
    return true
  }

  /** «Ahora no»: offered again tomorrow. */
  function dismiss(): void {
    dismissedOn.value = today.value
    track(UsageEvent.INSTALL_DISMISSED, {})
  }

  return {
    mode,
    isDismissedToday,
    justInstalled: readonly(justInstalled),
    /** An iPhone or iPad: the way out of another app's browser is Safari, not Chrome. */
    appleMobile: device ? isAppleMobile(device) : false,
    /** Whose menu the Android steps describe. */
    browser: device ? installBrowserOf(device.userAgent) : InstallBrowser.OTHER,
    install,
    dismiss,
    keepPrompt,
    rememberInstalled,
  }
}
