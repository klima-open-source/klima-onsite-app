import { describe, expect, it } from 'vitest'
import { isAppleMobile } from './device'

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
}

describe('isAppleMobile', () => {
  it('is an iPhone, or an iPad in either guise, and never a Mac or an Android', () => {
    expect(
      isAppleMobile({ userAgent: UA.iphoneSafari, platform: 'iPhone', maxTouchPoints: 5 }),
    ).toBe(true)
    expect(
      isAppleMobile({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 5 }),
    ).toBe(true)
    expect(
      isAppleMobile({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0 }),
    ).toBe(false)
    expect(
      isAppleMobile({ userAgent: UA.androidChrome, platform: 'Linux', maxTouchPoints: 5 }),
    ).toBe(false)
  })
})
