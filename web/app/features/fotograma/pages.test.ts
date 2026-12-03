import { describe, expect, it, vi } from 'vitest'
import { readAllPages } from '~/features/fotograma/pages'
import { PHOTOS_PAGE_SIZE } from '~/features/fotograma/rules'

// A point may have hundreds of frames: the list comes a page at a time and the player reads them all.

describe('readAllPages', () => {
  it('reads page after page, from where the last one ended, until there is no more', async () => {
    const read = vi.fn(async (offset: number) => ({
      items: [offset],
      hasMore: offset < PHOTOS_PAGE_SIZE * 2,
    }))

    expect(await readAllPages(read)).toEqual([0, PHOTOS_PAGE_SIZE, PHOTOS_PAGE_SIZE * 2])
    expect(read.mock.calls.map(([offset]) => offset)).toEqual([0, PHOTOS_PAGE_SIZE, PHOTOS_PAGE_SIZE * 2])
  })

  it('one page with nothing more is one read', async () => {
    const read = vi.fn(async () => ({ items: ['a'], hasMore: false }))

    expect(await readAllPages(read)).toEqual(['a'])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('a failing page fails the whole read', async () => {
    const read = vi.fn(async (offset: number) => {
      if (offset > 0) throw new Error('sin señal')
      return { items: [1], hasMore: true }
    })

    await expect(readAllPages(read)).rejects.toThrow('sin señal')
  })
})
