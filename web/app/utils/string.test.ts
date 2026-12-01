import { describe, expect, it } from 'vitest'
import { joinedWithY } from '~/utils/string'

describe('joinedWithY', () => {
  it('joins a list as it is said', () => {
    expect(joinedWithY([])).toBe('')
    expect(joinedWithY(['0055'])).toBe('0055')
    expect(joinedWithY(['0055', '0056'])).toBe('0055 y 0056')
    expect(joinedWithY(['0054', '0055', '0056'])).toBe('0054, 0055 y 0056')
  })
})
