/**
 * What kind of device and app this is. The one place that answers "is the app
 * installed?": the install card, the reminders, the usage record and the
 * readiness check all ask here.
 */

/** Opened from its home-screen icon, not in a browser tab. Browser only. */
export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/**
 * An iPhone or iPad — including an iPad that asks for the desktop site and says
 * it is a Mac. Pure: pass `navigator`, or what was read from it.
 */
export function isAppleMobile({
  userAgent,
  platform,
  maxTouchPoints,
}: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
}
