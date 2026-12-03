import type { Page } from '~/features/assignments/types'
import { PHOTOS_PAGE_SIZE } from '~/features/fotograma/rules'

/** Reads every page of a list, one after the other: the player needs the whole point. */
export async function readAllPages<T>(read: (offset: number) => Promise<Page<T>>): Promise<T[]> {
  const items: T[] = []
  for (let offset = 0; ; offset += PHOTOS_PAGE_SIZE) {
    const page = await read(offset)
    items.push(...page.items)
    if (!page.hasMore) return items
  }
}
