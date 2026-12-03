/**
 * The logic of the fotograma player, with no screen in it: which frame stands for each day, which days have none,
 * and how the player steps. One frame per day — the first of the day — and days without one are skipped by the
 * player and shown as gaps on the scrubber.
 *
 * The player uses the frames taken from the point's own angle (`same`) by default: they are the ones that line up.
 * Another framing covers its day for the point, and is only drawn when asked for («Incluir otros encuadres»).
 */
import type { PhotoFrame } from '~/features/fotograma/types'
import { PhotoFraming } from '~/features/fotograma/types'
import { APP_LOCALE, APP_TIME_ZONE, APP_UTC_OFFSET } from '~/config/app'
import { addDays } from '~/utils/date'

/** The speeds the player offers, in frames per second. */
export const PLAYER_SPEEDS = [1, 2, 4, 8] as const
export const DEFAULT_PLAYER_SPEED = 2

/** A day of the player, with the frame that stands for it. */
export interface DayFrame {
  day: string
  frame: PhotoFrame
}

/** A cell of the scrubber: a day, and its frame — or null for a day without one. */
export interface ScrubberCell {
  day: string
  frame: PhotoFrame | null
}

function isEarlier(a: PhotoFrame, b: PhotoFrame): boolean {
  return a.takenAt < b.takenAt || (a.takenAt === b.takenAt && a.id < b.id)
}

/**
 * The first frame of each day, in date order. A frame of another framing is left out unless `includeDifferent`: a
 * day that only has one is then a gap.
 */
export function framesPerDay(frames: readonly PhotoFrame[], includeDifferent: boolean): DayFrame[] {
  const first = new Map<string, PhotoFrame>()
  for (const frame of frames) {
    if (frame.framing === PhotoFraming.DIFFERENT && !includeDifferent) continue
    const kept = first.get(frame.takenOn)
    if (!kept || isEarlier(frame, kept)) first.set(frame.takenOn, frame)
  }
  return [...first.entries()]
    .map(([day, frame]) => ({ day, frame }))
    .toSorted((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** Every calendar day from the first frame's to the last's, the ones without a frame as gaps. */
export function scrubberOf(days: readonly DayFrame[]): ScrubberCell[] {
  const first = days[0]
  const last = days.at(-1)
  if (!first || !last) return []
  const byDay = new Map(days.map((item) => [item.day, item.frame]))
  const cells: ScrubberCell[] = []
  for (let day = first.day; day <= last.day; day = addDays(day, 1)) {
    cells.push({ day, frame: byDay.get(day) ?? null })
  }
  return cells
}

/** How many days the point has a frame for — of any framing: a day covered another way is covered. */
export function daysCovered(frames: readonly PhotoFrame[]): number {
  return new Set(frames.map((frame) => frame.takenOn)).size
}

/** The next frame to show: the following one, back to the first after the last. */
export function nextIndex(current: number, count: number): number {
  return count === 0 ? 0 : (current + 1) % count
}

/** Where the scrubber's cell `cell` leads in the player's days: the same day, or the nearest one before it (a gap shows the last frame). */
export function indexOfCell(cells: readonly ScrubberCell[], days: readonly DayFrame[], cell: number): number {
  const day = cells[cell]?.day
  if (day === undefined) return 0
  let found = 0
  days.forEach((item, index) => {
    if (item.day <= day) found = index
  })
  return found
}

/** How many frames after the one on screen are loaded ahead, so the next steps never wait for the network. */
export const PRELOAD_AHEAD = 4
/** When the player is this close to the last frame it has, the next page is asked for. */
export const LOAD_MORE_MARGIN = 8

/** The indexes to load ahead of `current`: the next ones that exist, no more than `ahead`. */
export function preloadIndexes(current: number, count: number, ahead: number = PRELOAD_AHEAD): number[] {
  const indexes: number[] = []
  for (let index = current + 1; index < count && indexes.length < ahead; index += 1) indexes.push(index)
  return indexes
}

/** Whether the next page of frames should be asked for: there is one, and the player is nearly at the end of what it has. */
export function needsMore(current: number, count: number, hasMore: boolean, margin: number = LOAD_MORE_MARGIN): boolean {
  return hasMore && current >= count - 1 - margin
}

/**
 * The frame to step to, or null to stay where it is: the next one that can be shown, back to the first after the last
 * — but only once its photo is loaded, so the speed is never faster than what is loaded; and at the last one while more
 * pages are still to come, it waits for them instead of going back. A frame whose photo failed (`failed`) is skipped,
 * never waited for: one bad photo does not stop the player.
 */
export function stepWhenReady(
  current: number,
  count: number,
  loaded: ReadonlySet<number>,
  hasMore: boolean,
  failed: ReadonlySet<number> = new Set(),
): number | null {
  if (count === 0) return null
  let candidate = current
  for (let step = 0; step < count; step += 1) {
    if (candidate === count - 1 && hasMore) return null
    candidate = nextIndex(candidate, count)
    if (candidate === current) return null
    if (failed.has(candidate)) continue
    return loaded.has(candidate) ? candidate : null
  }
  return null
}

/** The same frames with one of them no longer set aside: what «Publicar de nuevo» changes, in place. */
export function withRepublished(frames: readonly PhotoFrame[], frameId: string): PhotoFrame[] {
  return frames.map((frame) => (frame.id === frameId ? { ...frame, gaveUp: false } : frame))
}

/** How long a frame stays on screen at `speed` frames per second. */
export function frameDurationMs(speed: number): number {
  return Math.round(1000 / speed)
}

/** `3 de diciembre de 2026`, for the day of a frame. A day is a Bogotá day, written as `YYYY-MM-DD`. */
export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIME_ZONE, dateStyle: 'long' }).format(
    new Date(`${day}T12:00:00${APP_UTC_OFFSET}`),
  )
}
