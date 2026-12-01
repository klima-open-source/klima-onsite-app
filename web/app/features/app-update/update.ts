/**
 * When a new version of the app may take over the phone. Pure: the page reads
 * itself in `plugins/app-update.client.ts` and asks here.
 *
 * A new version is downloaded in the background and waits, installed, until
 * reloading the page loses nothing: never in the middle of a recording, a save,
 * a photo or a send, never with typed text not saved yet, never hidden (opening
 * the camera hides the page). Then it takes over on its own; nobody is asked
 * anything. A version that cannot find such a moment takes over the next time
 * the app is opened from closed.
 */

/** What a page tells its waiting service worker: take over now. Shared with `service-worker/sw.ts`. */
export const APPLY_UPDATE_MESSAGE = 'klima-apply-update'

/** Back from another app with nothing tapped: this long, so whatever was on its way back has arrived. */
export const RETURN_SETTLE_MS = 3_000

/** Left untouched this long, the report screen counts as idle. */
export const IDLE_MS = 2 * 60_000

/** How often an app left open asks whether there is a new version. */
export const UPDATE_CHECK_EVERY_MS = 60 * 60_000

/** Coming back to the app asks again, at most this often: the camera alone hides it many times. */
export const UPDATE_RECHECK_AFTER_MS = 15 * 60_000

/**
 * How many times a waiting version is told to take over before the page stops
 * asking until it comes back to the front: it refuses while another window is
 * open, and asking every few seconds would change nothing.
 */
export const TAKE_OVER_ASKS = 3

/** Where the next version of the app is, as this page sees it. */
export enum NewVersion {
  /** None found. */
  NONE = 'none',
  /** Installed, waiting for a moment to take over. */
  WAITING = 'waiting',
  /**
   * Already in charge, and this page still runs the old one: it was told to
   * take over and something started in between. The page reloads as soon as
   * that is over.
   */
  IN_CHARGE = 'in_charge',
}

export interface UpdateMoment {
  version: NewVersion
  visible: boolean
  /**
   * Something a reload would lose: a recording, an audio or photo being saved,
   * a send, an audio held on screen, typed text not saved yet, the camera open.
   */
  underWay: boolean
  /**
   * The report screen, which says everything it has under way: there, coming
   * back to it or leaving it untouched is safe too. Other screens may hold a
   * half-typed form nobody reports: there, only a screen not touched since it
   * opened is.
   */
  onReportScreen: boolean
  now: number
  /** When the app last came to the front, or opened. */
  visibleSince: number
  /** The last tap or key press since the app opened; null while there has been none. */
  lastTouchAt: number | null
  /**
   * The page about to be loaded will open: the phone has signal, or a copy of
   * this page that can start is stored. Without either, a reload lands on the
   * browser's error page.
   */
  landsSafely: boolean
}

/** Whether to bring in the new version now: tell the waiting one to take over, or reload into it. */
export function mayApplyUpdate(moment: UpdateMoment): boolean {
  const { version, visible, underWay, onReportScreen, now, visibleSince, lastTouchAt } = moment
  if (version === NewVersion.NONE || !visible || underWay || !moment.landsSafely) return false
  if (version === NewVersion.IN_CHARGE) return true
  // Just opened, nothing tapped yet: nothing to lose, on any screen.
  if (lastTouchAt === null) return true
  if (!onReportScreen) return false
  // Back from another app, nothing tapped since.
  if (lastTouchAt < visibleSince && now - visibleSince >= RETURN_SETTLE_MS) return true
  return now - lastTouchAt >= IDLE_MS
}
