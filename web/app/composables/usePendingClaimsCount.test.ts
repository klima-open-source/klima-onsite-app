import type { PeopleService } from '~/features/people/services/people'
import { describe, expect, it, vi } from 'vitest'
import { usePendingClaimsCount } from '~/composables/usePendingClaimsCount'

vi.stubGlobal('useState', <T>(_key: string, init: () => T) => ref(init()))

describe('usePendingClaimsCount', () => {
  it('knows no number until it asks, then keeps the server’s total', async () => {
    const listClaims = vi.fn().mockResolvedValue({ items: [], hasMore: false, total: 3 })
    const count = usePendingClaimsCount({ listClaims } as unknown as PeopleService)
    expect(count.total.value).toBeNull()

    await count.refresh()

    expect(count.total.value).toBe(3)
    expect(listClaims).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('leaves the number as it was when the call fails', async () => {
    const listClaims = vi
      .fn()
      .mockResolvedValueOnce({ items: [], hasMore: false, total: 2 })
      .mockRejectedValueOnce(new Error('sin señal'))
    const count = usePendingClaimsCount({ listClaims } as unknown as PeopleService)
    await count.refresh()

    await count.refresh()

    expect(count.total.value).toBe(2)
  })
})
