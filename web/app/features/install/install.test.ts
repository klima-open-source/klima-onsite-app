import type { InstallEnv } from '~/features/install/types'
import { describe, expect, it } from 'vitest'
import { chromeIntentUrl, installBrowserOf, installModeOf } from '~/features/install/install'
import { InstallBrowser, InstallMode } from '~/features/install/types'

/** Real user agents, as each browser sends them. */
const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsungInternet:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  androidEdge:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.2903.70',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  xiaomiBrowser:
    'Mozilla/5.0 (Linux; U; Android 12; es-us; Redmi Note 11 Build/SKQ1.211103.001) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/112.0.5615.136 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.10.1-gn',
  androidOpera:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 OPR/86.0.0.0',
  androidWhatsApp:
    'Mozilla/5.0 (Linux; Android 13; SM-A135M Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36',
  androidGmail:
    'Mozilla/5.0 (Linux; Android 12; moto g22 Build/STAS32.79-77-28-50; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.107 Mobile Safari/537.36',
  androidFacebook:
    'Mozilla/5.0 (Linux; Android 12; SM-A125M Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/447.0.0.37.106;]',
  iphoneFacebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/444.0.0.36.111;FBBV/553893423;FBDV/iPhone14,7;FBMD/iPhone;FBSN/iOS;FBSV/17.1.2;FBSS/3;FBID/phone;FBLC/es_LA;FBOP/5;FBRV/0]',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 315.0.0.29.109 (iPhone14,5; iOS 17_2; es_CO; es; scale=3.00; 1170x2532; 552189208)',
  iphoneGoogleApp:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/322.0.648915268 Mobile/15E148 Safari/604.1',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  /** iOS's WKWebView, as any app shows a page in it — and as a home-screen app identifies itself. */
  iphoneWebView:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneEdge:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/131.0.2903.68 Version/17.0 Mobile/15E148 Safari/604.1',
  iphoneFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  desktopFirefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

/** An Android phone in a browser tab, nothing offered nor installed yet. */
function env(overrides: Partial<InstallEnv>): InstallEnv {
  return {
    userAgent: UA.androidChrome,
    standalone: false,
    hasPrompt: false,
    installedHere: false,
    maxTouchPoints: 5,
    platform: 'Linux armv81',
    hasWakeLock: true,
    ...overrides,
  }
}

const iphone = { platform: 'iPhone', maxTouchPoints: 5 }

describe('installModeOf', () => {
  it('offers one tap on Android Chrome once the browser offered to install', () => {
    expect(installModeOf(env({ hasPrompt: true }))).toBe(InstallMode.PROMPT)
  })

  it('shows the menu steps on Android Chrome until the browser offers to install', () => {
    expect(installModeOf(env({ hasPrompt: false }))).toBe(InstallMode.ANDROID_MANUAL)
  })

  it('treats Samsung Internet as a browser that installs, not as an app', () => {
    expect(installModeOf(env({ userAgent: UA.samsungInternet, hasPrompt: true }))).toBe(
      InstallMode.PROMPT,
    )
    expect(installModeOf(env({ userAgent: UA.samsungInternet }))).toBe(InstallMode.ANDROID_MANUAL)
  })

  it.each([
    ['WhatsApp on Android (a WebView, `wv`)', UA.androidWhatsApp, {}],
    ['Gmail on Android', UA.androidGmail, {}],
    ['Facebook on Android', UA.androidFacebook, {}],
    ['Facebook on iPhone (FBAN/FBAV)', UA.iphoneFacebook, iphone],
    ['Instagram on iPhone', UA.iphoneInstagram, iphone],
    ['the Google app on iPhone, which still says Safari', UA.iphoneGoogleApp, iphone],
    ["any other app's own view on iPhone, which does not say Safari", UA.iphoneWebView, iphone],
  ])('sends %s out to a real browser', (_, userAgent, device) => {
    expect(installModeOf(env({ userAgent, ...device }))).toBe(InstallMode.IN_APP_BROWSER)
  })

  it('never takes an install offer inside another app for a real one', () => {
    expect(installModeOf(env({ userAgent: UA.androidWhatsApp, hasPrompt: true }))).toBe(
      InstallMode.IN_APP_BROWSER,
    )
  })

  it('shows the three Safari steps on an iPhone', () => {
    expect(installModeOf(env({ userAgent: UA.iphoneSafari, ...iphone }))).toBe(
      InstallMode.IOS_SAFARI,
    )
  })

  it("gives Chrome and Edge on an iPhone with iOS 16.4 or later their own Compartir's steps", () => {
    // iOS 16.4 is told by what its WebKit can do (the Screen Wake Lock), not by the user agent.
    expect(installModeOf(env({ userAgent: UA.iphoneChrome, ...iphone }))).toBe(
      InstallMode.IOS_BROWSER_SHARE,
    )
    expect(installModeOf(env({ userAgent: UA.iphoneEdge, ...iphone }))).toBe(
      InstallMode.IOS_BROWSER_SHARE,
    )
  })

  it('asks to open Safari from Chrome on an older iPhone, and from the other iPhone browsers', () => {
    expect(installModeOf(env({ userAgent: UA.iphoneChrome, ...iphone, hasWakeLock: false }))).toBe(
      InstallMode.IOS_OTHER_BROWSER,
    )
    expect(installModeOf(env({ userAgent: UA.iphoneFirefox, ...iphone }))).toBe(
      InstallMode.IOS_OTHER_BROWSER,
    )
  })

  it('keeps Safari on its own steps on any iOS', () => {
    expect(installModeOf(env({ userAgent: UA.iphoneSafari, ...iphone, hasWakeLock: false }))).toBe(
      InstallMode.IOS_SAFARI,
    )
  })

  it('knows an iPad that says it is a Mac by its touch screen', () => {
    const ipad = env({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 5 })
    const mac = env({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0 })

    expect(installModeOf(ipad)).toBe(InstallMode.IOS_SAFARI)
    expect(installModeOf(mac)).toBe(InstallMode.DESKTOP)
  })

  it('offers nothing on a computer, even when its browser could install', () => {
    const windows = { platform: 'Win32', maxTouchPoints: 0 }

    expect(installModeOf(env({ userAgent: UA.desktopFirefox, ...windows }))).toBe(
      InstallMode.DESKTOP,
    )
    expect(installModeOf(env({ userAgent: UA.desktopChrome, ...windows, hasPrompt: true }))).toBe(
      InstallMode.DESKTOP,
    )
  })

  it('offers nothing once opened from the home screen', () => {
    expect(installModeOf(env({ standalone: true, hasPrompt: true }))).toBe(InstallMode.INSTALLED)
    // An iPhone's home-screen app drops "Safari" from its user agent: still installed, not an app's browser.
    expect(installModeOf(env({ userAgent: UA.iphoneWebView, ...iphone, standalone: true }))).toBe(
      InstallMode.INSTALLED,
    )
  })

  it('offers nothing in the tab that already installed it, until the browser offers again', () => {
    expect(installModeOf(env({ installedHere: true }))).toBe(InstallMode.INSTALLED)
    // Chrome only offers when the app is not on the phone: it was removed since.
    expect(installModeOf(env({ installedHere: true, hasPrompt: true }))).toBe(InstallMode.PROMPT)
  })
})

describe('installBrowserOf', () => {
  it.each([
    ['Chrome', UA.androidChrome, InstallBrowser.CHROME],
    ['Samsung Internet', UA.samsungInternet, InstallBrowser.SAMSUNG],
    ['Edge', UA.androidEdge, InstallBrowser.EDGE],
    ['Firefox', UA.androidFirefox, InstallBrowser.FIREFOX],
    ['the Xiaomi browser', UA.xiaomiBrowser, InstallBrowser.OTHER],
    ['Opera', UA.androidOpera, InstallBrowser.OTHER],
  ])('reads %s on Android by its own menu', (_, userAgent, browser) => {
    expect(installBrowserOf(userAgent)).toBe(browser)
  })

  it('shows the menu steps of each Android browser until it offers to install by itself', () => {
    for (const userAgent of [UA.androidEdge, UA.androidFirefox, UA.xiaomiBrowser]) {
      expect(installModeOf(env({ userAgent }))).toBe(InstallMode.ANDROID_MANUAL)
    }
    expect(installModeOf(env({ userAgent: UA.androidEdge, hasPrompt: true }))).toBe(
      InstallMode.PROMPT,
    )
  })
})

describe('chromeIntentUrl', () => {
  it('opens the same address in Chrome', () => {
    expect(chromeIntentUrl('https://klima-onsite.vercel.app/login')).toBe(
      'intent://klima-onsite.vercel.app/login#Intent;scheme=https;package=com.android.chrome;end',
    )
  })

  it('keeps the query, drops the fragment', () => {
    expect(chromeIntentUrl('https://klima-onsite.vercel.app/login?redirect=%2F#top')).toBe(
      'intent://klima-onsite.vercel.app/login?redirect=%2F#Intent;scheme=https;package=com.android.chrome;end',
    )
  })
})
