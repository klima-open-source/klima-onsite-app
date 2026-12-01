import { describe, expect, it } from 'vitest'
import { clipReply } from '~/features/reports/prompt-text'

describe('clipReply', () => {
  it('puts what Claude wrote on one line', () => {
    expect(clipReply('  Hincado\n\tMG2  ', 80)).toBe('Hincado MG2')
  })

  it('never cuts an emoji in half, which the database would refuse', () => {
    // Cut by UTF-16 units, 'a😀b' at 3 kept half of the emoji: a lone surrogate.
    const clipped = clipReply('a😀b', 3)

    expect(clipped).toBe('a…')
    expect(clipped.isWellFormed()).toBe(true)
  })

  it('stays within the limit the schemas count, emoji included', () => {
    const clipped = clipReply(`${'x'.repeat(8)}😀😀😀`, 10)

    expect(clipped).toBe(`${'x'.repeat(8)}…`)
    expect(clipped.length).toBeLessThanOrEqual(10)
  })
})
