import type { UpdateMoment } from '~/features/app-update/update'
import { describe, expect, it } from 'vitest'
import { IDLE_MS, mayApplyUpdate, NewVersion, RETURN_SETTLE_MS } from '~/features/app-update/update'

const OPENED = 1_000_000

/** The report screen, just opened and untouched, with a new version waiting. */
function moment(overrides: Partial<UpdateMoment>): UpdateMoment {
  return {
    version: NewVersion.WAITING,
    visible: true,
    underWay: false,
    onReportScreen: true,
    now: OPENED + 500,
    visibleSince: OPENED,
    lastTouchAt: null,
    landsSafely: true,
    ...overrides,
  }
}

describe('mayApplyUpdate', () => {
  it('applies a waiting version on a screen nobody has touched since it opened', () => {
    expect(mayApplyUpdate(moment({}))).toBe(true)
    expect(mayApplyUpdate(moment({ onReportScreen: false }))).toBe(true)
  })

  it('has nothing to apply when there is no new version', () => {
    expect(mayApplyUpdate(moment({ version: NewVersion.NONE }))).toBe(false)
  })

  it('never applies while anything a reload would lose is under way', () => {
    // A recording, a save, a photo, a send, unsaved text: all of it reads as `underWay`.
    expect(mayApplyUpdate(moment({ underWay: true }))).toBe(false)
    expect(
      mayApplyUpdate(moment({ underWay: true, lastTouchAt: OPENED, now: OPENED + IDLE_MS * 10 })),
    ).toBe(false)
    expect(mayApplyUpdate(moment({ underWay: true, version: NewVersion.IN_CHARGE }))).toBe(false)
  })

  it('never applies while the page is hidden: opening the camera hides it', () => {
    expect(mayApplyUpdate(moment({ visible: false }))).toBe(false)
    expect(mayApplyUpdate(moment({ visible: false, version: NewVersion.IN_CHARGE }))).toBe(false)
  })

  it('never reloads into nothing: no signal and no copy of the page that can start', () => {
    expect(mayApplyUpdate(moment({ landsSafely: false }))).toBe(false)
    expect(mayApplyUpdate(moment({ landsSafely: false, version: NewVersion.IN_CHARGE }))).toBe(
      false,
    )
    expect(
      mayApplyUpdate(moment({ landsSafely: false, lastTouchAt: OPENED, now: OPENED + IDLE_MS })),
    ).toBe(false)
  })

  it('waits on a screen in use, and applies once the report screen sits untouched', () => {
    const touched = moment({ lastTouchAt: OPENED + 1000 })

    expect(mayApplyUpdate({ ...touched, now: OPENED + 1000 + IDLE_MS - 1 })).toBe(false)
    expect(mayApplyUpdate({ ...touched, now: OPENED + 1000 + IDLE_MS })).toBe(true)
  })

  it('applies when the resident comes back to the report screen, once it has settled', () => {
    const back = OPENED + 60_000
    const returned = moment({ lastTouchAt: OPENED + 2000, visibleSince: back })

    expect(mayApplyUpdate({ ...returned, now: back + RETURN_SETTLE_MS - 1 })).toBe(false)
    expect(mayApplyUpdate({ ...returned, now: back + RETURN_SETTLE_MS })).toBe(true)
    // Tapped since coming back: the screen is in use again.
    expect(mayApplyUpdate({ ...returned, lastTouchAt: back + 100, now: back + 5000 })).toBe(false)
  })

  it('on other screens, waits for the next fresh open once something was touched', () => {
    const office = moment({ onReportScreen: false, lastTouchAt: OPENED + 1000 })

    expect(mayApplyUpdate({ ...office, now: OPENED + IDLE_MS * 10 })).toBe(false)
    expect(
      mayApplyUpdate({ ...office, visibleSince: OPENED + 60_000, now: OPENED + 60_000 * 2 }),
    ).toBe(false)
  })

  it('reloads into a version already in charge as soon as nothing is under way', () => {
    // Told to take over, and a tap started something in between: the page waited for it.
    const inCharge = moment({ version: NewVersion.IN_CHARGE, lastTouchAt: OPENED + 400 })

    expect(mayApplyUpdate({ ...inCharge, now: OPENED + 450 })).toBe(true)
    expect(mayApplyUpdate({ ...inCharge, onReportScreen: false })).toBe(true)
  })
})
