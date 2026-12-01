import { describe, expect, it } from 'vitest'
import { isIdleOperatingFarm } from '~/utils/operating-farm'

describe('isIdleOperatingFarm', () => {
  it('is a farm that operates with nobody and nothing reported, and only that', () => {
    expect(isIdleOperatingFarm(true, 0, 0)).toBe(true)
    expect(isIdleOperatingFarm(true, 1, 0)).toBe(false)
    expect(isIdleOperatingFarm(true, 0, 1)).toBe(false)
    expect(isIdleOperatingFarm(false, 0, 0)).toBe(false)
  })
})
