import type { PhotoFrame } from '~/features/fotograma/types'
import { describe, expect, it } from 'vitest'
import {
  dayLabel,
  daysCovered,
  frameDurationMs,
  framesPerDay,
  indexOfCell,
  needsMore,
  nextIndex,
  preloadIndexes,
  scrubberOf,
  stepWhenReady,
  withRepublished,
} from '~/features/fotograma/player'
import { PhotoFraming } from '~/features/fotograma/types'

// The fotograma player: one frame per day — the first of the day, of the point's own angle by default — with the
// days that have none skipped by the player and shown as gaps on the scrubber.

function frame(id: string, takenAt: string, changes: Partial<PhotoFrame> = {}): PhotoFrame {
  return {
    id,
    pointId: 'p1',
    takenOn: takenAt.slice(0, 10),
    takenAt: `${takenAt}:00.000Z`,
    takerName: 'Ana',
    framing: PhotoFraming.SAME,
    firstOfDay: true,
    publishedAt: null,
    late: false,
    imageUrl: `/api/photo-frames/${id}/image`,
    gaveUp: false,
    ...changes,
  }
}

describe('framesPerDay', () => {
  it('takes the first frame of each day, in date order, whatever order they come in', () => {
    const frames = [
      frame('c', '2026-12-03T14:00'),
      frame('a', '2026-12-01T12:00'),
      frame('b', '2026-12-01T09:00'),
      frame('d', '2026-12-03T08:00'),
    ]

    expect(framesPerDay(frames, false).map((item) => [item.day, item.frame.id])).toEqual([
      ['2026-12-01', 'b'],
      ['2026-12-03', 'd'],
    ])
  })

  it('leaves out other framings by default, and a day that only has one becomes a gap', () => {
    const frames = [
      frame('a', '2026-12-01T12:00'),
      frame('b', '2026-12-02T12:00', { framing: PhotoFraming.DIFFERENT }),
      frame('c', '2026-12-03T12:00'),
    ]

    expect(framesPerDay(frames, false).map((item) => item.day)).toEqual(['2026-12-01', '2026-12-03'])
  })

  it('«Incluir otros encuadres» brings them back, and the first of the day is still the earliest of any framing', () => {
    const frames = [
      frame('a', '2026-12-01T12:00'),
      frame('b', '2026-12-01T08:00', { framing: PhotoFraming.DIFFERENT }),
      frame('c', '2026-12-02T12:00', { framing: PhotoFraming.DIFFERENT }),
    ]

    expect(framesPerDay(frames, true).map((item) => [item.day, item.frame.id])).toEqual([
      ['2026-12-01', 'b'],
      ['2026-12-02', 'c'],
    ])
  })

  it('a day with a same frame later than a different one shows the same one by default', () => {
    const frames = [
      frame('b', '2026-12-01T08:00', { framing: PhotoFraming.DIFFERENT }),
      frame('a', '2026-12-01T12:00'),
    ]

    expect(framesPerDay(frames, false)[0]?.frame.id).toBe('a')
  })

  it('breaks a tie of the same instant by id, so the pick never depends on the order', () => {
    const one = frame('a', '2026-12-01T12:00')
    const two = frame('b', '2026-12-01T12:00')

    expect(framesPerDay([two, one], false)[0]?.frame.id).toBe('a')
    expect(framesPerDay([one, two], false)[0]?.frame.id).toBe('a')
  })

  it('has nothing for no frames', () => {
    expect(framesPerDay([], false)).toEqual([])
  })
})

describe('the scrubber', () => {
  it('has a cell for every calendar day between the first frame and the last, the empty ones as gaps', () => {
    const days = framesPerDay(
      [frame('a', '2026-11-29T12:00'), frame('b', '2026-12-02T12:00'), frame('c', '2026-12-03T12:00')],
      false,
    )

    expect(scrubberOf(days).map((cell) => [cell.day, cell.frame?.id ?? null])).toEqual([
      ['2026-11-29', 'a'],
      ['2026-11-30', null],
      ['2026-12-01', null],
      ['2026-12-02', 'b'],
      ['2026-12-03', 'c'],
    ])
  })

  it('crosses a month and a year without losing a day', () => {
    const days = framesPerDay([frame('a', '2026-12-30T12:00'), frame('b', '2027-01-02T12:00')], false)

    expect(scrubberOf(days).map((cell) => cell.day)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  })

  it('is empty without frames, and one cell for one', () => {
    expect(scrubberOf([])).toEqual([])
    expect(scrubberOf(framesPerDay([frame('a', '2026-12-01T12:00')], false))).toHaveLength(1)
  })

  it('a gap shows the last frame before it', () => {
    const days = framesPerDay([frame('a', '2026-12-01T12:00'), frame('b', '2026-12-04T12:00')], false)
    const cells = scrubberOf(days)

    expect(indexOfCell(cells, days, 0)).toBe(0)
    expect(indexOfCell(cells, days, 2)).toBe(0)
    expect(indexOfCell(cells, days, 3)).toBe(1)
    expect(indexOfCell(cells, days, 99)).toBe(0)
  })
})

describe('the days covered', () => {
  it('counts the days with a frame of any framing, not the frames', () => {
    const frames = [
      frame('a', '2026-12-01T12:00'),
      frame('b', '2026-12-01T13:00'),
      frame('c', '2026-12-02T12:00', { framing: PhotoFraming.DIFFERENT }),
    ]

    expect(daysCovered(frames)).toBe(2)
    expect(daysCovered([])).toBe(0)
  })
})

describe('stepping', () => {
  it('goes to the next frame and back to the first after the last', () => {
    expect(nextIndex(0, 3)).toBe(1)
    expect(nextIndex(2, 3)).toBe(0)
    expect(nextIndex(0, 0)).toBe(0)
  })

  it('stays on screen longer at a lower speed', () => {
    expect(frameDurationMs(1)).toBe(1000)
    expect(frameDurationMs(4)).toBe(250)
    expect(frameDurationMs(2)).toBeGreaterThan(frameDurationMs(8))
  })
})

describe('the day label', () => {
  it('writes a Bogotá day in words, in Spanish', () => {
    expect(dayLabel('2026-12-03')).toBe('3 de diciembre de 2026')
    expect(dayLabel('2027-01-01')).toBe('1 de enero de 2027')
  })
})

describe('loading ahead and by pages', () => {
  it('loads the next few frames, never past the last', () => {
    expect(preloadIndexes(0, 10)).toEqual([1, 2, 3, 4])
    expect(preloadIndexes(8, 10)).toEqual([9])
    expect(preloadIndexes(9, 10)).toEqual([])
    expect(preloadIndexes(0, 10, 2)).toEqual([1, 2])
  })

  it('asks for the next page only when there is one and the player is nearly at the end of what it has', () => {
    expect(needsMore(0, 100, true)).toBe(false)
    expect(needsMore(91, 100, true)).toBe(true)
    expect(needsMore(99, 100, true)).toBe(true)
    expect(needsMore(99, 100, false)).toBe(false)
  })

  it('steps only to a frame that is loaded: the speed is capped by what has arrived', () => {
    expect(stepWhenReady(0, 3, new Set([1]), false)).toBe(1)
    expect(stepWhenReady(0, 3, new Set(), false)).toBeNull()
    expect(stepWhenReady(1, 3, new Set([0, 1]), false)).toBeNull()
  })

  it('goes back to the first after the last, unless more pages are coming: then it waits for them', () => {
    expect(stepWhenReady(2, 3, new Set([0]), false)).toBe(0)
    expect(stepWhenReady(2, 3, new Set([0]), true)).toBeNull()
  })

  it('has nowhere to step with no frames', () => {
    expect(stepWhenReady(0, 0, new Set(), false)).toBeNull()
  })
})

describe('a frame whose photo failed', () => {
  it('is skipped, never waited for: the player goes on to the next one that can be shown', () => {
    const loaded = new Set([0, 3])
    expect(stepWhenReady(0, 5, loaded, false, new Set([1, 2]))).toBe(3)
  })

  it('still waits for a photo that is neither loaded nor failed', () => {
    expect(stepWhenReady(0, 5, new Set([0]), false, new Set([1]))).toBeNull()
  })

  it('goes back to the first after the last, skipping the failed ones there too', () => {
    expect(stepWhenReady(3, 4, new Set([0, 1, 3]), false, new Set([0]))).toBe(1)
  })

  it('stays when every other frame failed, and waits at the end for more pages instead of wrapping', () => {
    expect(stepWhenReady(1, 3, new Set([1]), false, new Set([0, 2]))).toBeNull()
    expect(stepWhenReady(2, 3, new Set([0, 1, 2]), true, new Set([1]))).toBeNull()
  })

  it('republishing changes that frame and no other, in place', () => {
    const frames = [frame('a', '2026-12-01T10:00', { gaveUp: true }), frame('b', '2026-12-02T10:00', { gaveUp: true })]
    expect(withRepublished(frames, 'a').map((item) => item.gaveUp)).toEqual([false, true])
    expect(frames[0]?.gaveUp).toBe(true)
  })
})
