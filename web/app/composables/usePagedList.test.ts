import { describe, expect, it } from 'vitest'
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
