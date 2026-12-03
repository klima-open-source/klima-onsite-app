/**
 * The key an item is grouped by in the balance and the catalogue: what was said, lowercase, without accents or
 * punctuation, and each word in the singular — so «paneles» and «panel» are one item. A cheap, predictable rule over
 * Spanish plurals, not a dictionary: an item it gets wrong is still one key per way of saying it, which the person
 * sees in the catalogue; Edgar and Camilo map keys to the platform's SKUs (`inventory_item_links`).
 */
import { ITEM_NAME_MAX } from '~/features/inventory/rules'

const VOWELS = 'aeiou'
/** Words that end in «s» and are not a plural. */
const NOT_PLURAL = new Set(['gas', 'mes', 'lunes', 'martes', 'pais', 'tijeras', 'alicates', 'lentes'])

function singular(word: string): string {
  if (word.length < 4 || !word.endsWith('s') || NOT_PLURAL.has(word)) return word
  // lápices → lapiz
  if (word.endsWith('ces')) return `${word.slice(0, -3)}z`
  // paneles, interruptores, colores: a vowel, a consonant that takes «es», then «es».
  if (word.endsWith('es') && 'lnrdzj'.includes(word[word.length - 3]!) && VOWELS.includes(word[word.length - 4]!)) {
    return word.slice(0, -2)
  }
  // cables, tornillos, rollos
  if (VOWELS.includes(word[word.length - 2]!)) return word.slice(0, -1)
  return word
}

export function normalizeItemKey(name: string): string {
  const words = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
  return words.join(' ').slice(0, ITEM_NAME_MAX).trim()
}
