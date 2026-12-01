/**
 * Installing the app on the phone: the first thing a resident is offered. The
 * rules are in `install.ts`; the card is `components/InstallCard.vue`.
 */

/** How this phone can install the app, which decides what the install card shows. */
export enum InstallMode {
  /** Opened from its home-screen icon, or installed from this very browser: nothing to offer. */
  INSTALLED = 'installed',
  /** An Android browser offered to install: one tap opens the phone's own dialog. */
  PROMPT = 'prompt',
  /** An Android browser that has not offered yet: the steps through its menu. */
  ANDROID_MANUAL = 'android_manual',
  /** Safari on an iPhone or iPad: Compartir → Agregar a inicio → Agregar. */
  IOS_SAFARI = 'ios_safari',
  /** Chrome or Edge on an iPhone with iOS 16.4 or later: their own Compartir adds to the home screen too. */
  IOS_BROWSER_SHARE = 'ios_browser_share',
  /** Another browser on an iPhone, or an older iOS: only Safari adds to the home screen. */
  IOS_OTHER_BROWSER = 'ios_other_browser',
  /** The browser inside WhatsApp, Gmail, Facebook…: it cannot install anything. */
  IN_APP_BROWSER = 'in_app_browser',
  /** A computer: the office uses the app in a tab. */
  DESKTOP = 'desktop',
}

/** What the browser tells about this phone, enough to pick an `InstallMode`. */
export interface InstallEnv {
  userAgent: string
  /** Opened from the home screen (`display-mode: standalone`, or `navigator.standalone` on iOS). */
  standalone: boolean
  /** The browser offered to install (`beforeinstallprompt`), and the offer is still unused. */
  hasPrompt: boolean
  /** This browser installed the app earlier: it said so (`appinstalled`), or the person accepted. */
  installedHere: boolean
  maxTouchPoints: number
  /** `navigator.platform`: an iPad asking for the desktop site says `MacIntel`. */
  platform: string
  /**
   * The browser has the Screen Wake Lock API. On an iPhone every browser runs
   * the system's WebKit, which has it from iOS 16.4: the release that lets
   * Chrome and Edge add to the home screen.
   */
  hasWakeLock: boolean
}

/** Whose menu the Android steps describe: each browser puts «Instalar» somewhere else. */
export enum InstallBrowser {
  /** ⋮ at the top right. */
  CHROME = 'chrome',
  /** ≡ at the bottom. */
  SAMSUNG = 'samsung',
  /** … at the bottom. */
  EDGE = 'edge',
  /** ⋮, at the top or the bottom as the toolbar is set. */
  FIREFOX = 'firefox',
  /** Any other (Mi Browser, Opera…): steps that hold in all of them. */
  OTHER = 'other',
}

/** Chrome's install offer; not in TypeScript's DOM types. */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
