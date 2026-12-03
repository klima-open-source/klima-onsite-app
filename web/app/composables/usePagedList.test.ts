import { describe, expect, it, vi } from 'vitest'
import { usePagedList } from '~/composables/usePagedList'

interface Row {
  id: string
}

function later<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

describe('usePagedList', () => {
  it('adds the next page and shows an item that slid into it again only once', async () => {
    const pages = [
      { items: [{ id: 'a' }, { id: 'b' }], hasMore: true },
      { items: [{ id: 'b' }, { id: 'c' }], hasMore: false },
    ]
    const list = usePagedList<Row>(async (page) => pages[page - 1] ?? { items: [], hasMore: false }, (row) => row.id)

    await list.reload()
    await list.more()

    expect(list.items.map((row) => row.id)).toEqual(['a', 'b', 'c'])
  })

  it('goes through with a reload while «Cargar más» is on its way, and drops the old answer', async () => {
    const slow = later<{ items: Row[]; hasMore: boolean }>()
    let calls = 0
    const list = usePagedList<Row>(
      (page) => {
        calls++
        if (page === 2) return slow.promise
        return Promise.resolve({ items: [{ id: 'nueva' }], hasMore: true })
      },
      (row) => row.id,
    )
    await list.reload()
    const more = list.more()

    await list.reload()
    slow.resolve({ items: [{ id: 'vieja' }], hasMore: false })
    await more

    expect(calls).toBe(3)
    expect(list.items.map((row) => row.id)).toEqual(['nueva'])
    expect(list.isLoading).toBe(false)
  })
})


const pageOf = (n: number, last = 3) => ({
  items: [{ id: `p${n}a` }, { id: `p${n}b` }],
  hasMore: n < last,
})

describe('usePagedList.refresh', () => {
  it('asks again for the pages already on screen and keeps the page the person had reached', async () => {
    const fetchPage = vi.fn(async (n: number) => pageOf(n))
    const list = usePagedList(fetchPage, (item) => item.id)
    await list.reload()
    await list.more()
    fetchPage.mockClear()

    await list.refresh()

    expect(fetchPage.mock.calls.map(([n]) => n)).toEqual([1, 2])
    expect(list.items.map((item) => item.id)).toEqual(['p1a', 'p1b', 'p2a', 'p2b'])
    expect(list.hasMore).toBe(true)
    await list.more()
    expect(fetchPage).toHaveBeenLastCalledWith(3)
  })

  it('keeps what is on screen until the new pages arrive, and shows a failure without emptying the list', async () => {
    const fetchPage = vi.fn(async (n: number) => pageOf(n))
    const list = usePagedList(fetchPage, (item) => item.id)
    await list.reload()
    fetchPage.mockRejectedValueOnce(new Error('Sin conexión.'))

    await list.refresh()

    expect(list.items).toHaveLength(2)
    expect(list.error?.message).toBe('Sin conexión.')
  })

  it('an answer of a refresh that a later call overtook is dropped', async () => {
    let release: (value: ReturnType<typeof pageOf>) => void = () => {}
    const fetchPage = vi
      .fn<(n: number) => Promise<ReturnType<typeof pageOf>>>()
      .mockResolvedValueOnce(pageOf(1))
      .mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
      .mockResolvedValueOnce({ items: [{ id: 'new' }], hasMore: false })
    const list = usePagedList(fetchPage, (item) => item.id)
    await list.reload()

    const slow = list.refresh()
    await list.refresh()
    release(pageOf(1))
    await slow

    expect(list.items.map((item) => item.id)).toEqual(['new'])
  })

  it('drops the pages after the last one when the list got shorter', async () => {
    let last = 2
    const fetchPage = vi.fn(async (n: number) => pageOf(n, last))
    const list = usePagedList(fetchPage, (item) => item.id)
    await list.reload()
    await list.more()
    last = 1

    await list.refresh()

    expect(list.items.map((item) => item.id)).toEqual(['p1a', 'p1b'])
    expect(list.hasMore).toBe(false)
  })
})
