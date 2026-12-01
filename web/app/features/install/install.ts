/**
 * Which way this phone can install the app. Pure: the browser is read by
 * `useInstallApp`, and only what it read comes in here.
 */
import type { InstallEnv } from '~/features/install/types'
import { InstallBrowser, InstallMode } from '~/features/install/types'
import { isAppleMobile } from '~/utils/device'

/**
 * «Ahora no», with the day it was said: the card comes back the next day. Per
 * phone, not per person: on the login screen nobody is signed in yet.
 */
export const INSTALL_DISMISSED_STORAGE_KEY = 'klima:install-dismissed'

/** This browser installed the app. Its tab stays a tab, so `standalone` alone cannot tell. */
export const INSTALLED_HERE_STORAGE_KEY = 'klima:installed-here'

const CHROME_PACKAGE = 'com.android.chrome'

/**
 * Browsers inside another app, which cannot install: Android's WebView says
 * `wv`, and the apps residents get links in name themselves.
 */
const IN_APP_BROWSER =
  /; wv\)|WhatsApp|Gmail|FBAN|FBAV|FB_IAB|Instagram|Outlook|LinkedInApp|TikTok|musical_ly|BytedanceWebview|GSA\//

/** iPhone browsers other than Safari. */
const IOS_OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//

/** iPhone browsers whose own Compartir adds to the home screen, from iOS 16.4. */
const IOS_SHARE_BROWSER = /CriOS|EdgiOS/

/** Android browsers built on Chrome that name themselves, each with its own menu. */
const OTHER_CHROMIUM =
  /MiuiBrowser|OPR\/|UCBrowser|YaBrowser|HuaweiBrowser|HeyTapBrowser|VivoBrowser|Vivaldi|DuckDuckGo/

export function installModeOf(env: InstallEnv): InstallMode {
  if (env.standalone) return InstallMode.INSTALLED

  const apple = isAppleMobile(env)
  if (!apple && !/Android/.test(env.userAgent)) return InstallMode.DESKTOP

  // On an iPhone every real browser still says "Safari"; an app's own view does not.
  if (IN_APP_BROWSER.test(env.userAgent) || (apple && !/Safari\//.test(env.userAgent))) {
    return InstallMode.IN_APP_BROWSER
  }
  if (apple) {
    if (!IOS_OTHER_BROWSER.test(env.userAgent)) return InstallMode.IOS_SAFARI
    // The iOS version by what its WebKit can do; the browser only by its name.
    return IOS_SHARE_BROWSER.test(env.userAgent) && env.hasWakeLock
      ? InstallMode.IOS_BROWSER_SHARE
      : InstallMode.IOS_OTHER_BROWSER
  }

  // Chrome offers only while the app is not on the phone: an offer beats an old "installed".
  if (env.hasPrompt) return InstallMode.PROMPT
  return env.installedHere ? InstallMode.INSTALLED : InstallMode.ANDROID_MANUAL
}

/**
 * Whose menu the Android steps describe. Only by name: nothing a page can test
 * tells one browser's menu from another's — whether it offers to install by
 * itself is already `InstallMode.PROMPT`.
 */
export function installBrowserOf(userAgent: string): InstallBrowser {
  if (/SamsungBrowser\//.test(userAgent)) return InstallBrowser.SAMSUNG
  if (/EdgA\//.test(userAgent)) return InstallBrowser.EDGE
  if (/Firefox\//.test(userAgent)) return InstallBrowser.FIREFOX
  if (/Chrome\//.test(userAgent) && !OTHER_CHROMIUM.test(userAgent)) return InstallBrowser.CHROME
  return InstallBrowser.OTHER
}

/**
 * A link that opens the same address in Chrome, out of the app it was opened
 * in. The fragment is dropped: it is where an intent puts its own instructions.
 */
export function chromeIntentUrl(url: string): string {
  const { protocol, host, pathname, search } = new URL(url)
  const scheme = protocol.replace(/:$/, '')
  return `intent://${host}${pathname}${search}#Intent;scheme=${scheme};package=${CHROME_PACKAGE};end`
}
