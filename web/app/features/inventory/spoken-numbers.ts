/**
 * The numbers a person said in a dictation, digits or words — so that a quantity the model reports can be checked
 * against what was actually SAID. The model never invents a number: one that is not among these is dropped, and the
 * person fills it in.
 *
 * Reads digits (`40`, `2,5`, `1.200`), numbers in Spanish words up to the millions («veintitrés», «treinta y cinco»,
 * «ciento veinte», «dos mil»), «media»/«medio», «dos y media», «un»/«una», «un par» and «una docena». A compound number
 * is one number: «treinta y cinco» says 35 and neither 30 nor 5.
 */

import { parseQuantity, QuantityReading } from '~/features/inventory/quantity'

const UNITS: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
}
const TENS: Record<string, number> = {
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
}
const HUNDREDS: Record<string, number> = {
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
}
const HALF = new Set(['medio', 'media'])
const SPECIAL: Record<string, number> = { par: 2, docena: 12 }

/** Letters only, lowercase, no accents. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

/** The numbers a digit group can be (`parseQuantity`: «1.200» is 1200, «1,5» is 1.5, «1.5» both): none when it is not one. */
function digitsValues(token: string): number[] {
  const read = parseQuantity(token)
  if (read.reading === QuantityReading.OK) return [read.value]
  if (read.reading === QuantityReading.AMBIGUOUS) return [read.decimal, read.thousands]
  return []
}

/** Whether the word belongs to a spoken number. */
function isNumeral(word: string): boolean {
  return word in UNITS || word in TENS || word in HUNDREDS || word === 'mil' || word === 'y'
}

/** The value of a run of numeral words, or null when it is not a number («y» alone, a trailing «y»). */
function wordsValue(words: readonly string[]): number | null {
  let total = 0
  let current = 0
  let any = false
  for (const word of words) {
    if (word === 'y') continue
    any = true
    if (word in UNITS) current += UNITS[word]!
    else if (word in TENS) current += TENS[word]!
    else if (word in HUNDREDS) current += HUNDREDS[word]!
    else if (word === 'mil') {
      total += (current === 0 ? 1 : current) * 1000
      current = 0
    }
  }
  return any ? total + current : null
}

/** Every number said in the text, each phrase once. */
export function numbersSaid(text: string): Set<number> {
  const found = new Set<number>()
  const tokens = plain(text).match(/[a-z]+|\d[\d.,]*\d|\d/g) ?? []
  let index = 0
  while (index < tokens.length) {
    const token = tokens[index]!
    if (/^\d/.test(token)) {
      // Said in digits: every reading is allowed, because the person confirms the number she sees.
      digitsValues(token).forEach(value => found.add(value))
      index += 1
      continue
    }
    // «un par», «una docena»: the article is part of the phrase, not a one said apart.
    if ((token === 'un' || token === 'una') && tokens[index + 1]! in SPECIAL) {
      index += 1
      continue
    }
    if (token in SPECIAL) {
      found.add(SPECIAL[token]!)
      index += 1
      continue
    }
    if (HALF.has(token)) {
      found.add(0.5)
      index += 1
      continue
    }
    if (isNumeral(token) && token !== 'y') {
      let end = index
      // «y» joins words only between two numerals («treinta y cinco»); never at the end.
      while (end + 1 < tokens.length && isNumeral(tokens[end + 1]!) && !(tokens[end + 1] === 'y' && !isNumeral(tokens[end + 2] ?? ''))) {
        end += 1
      }
      const run = tokens.slice(index, end + 1)
      const next = tokens[end + 1]
      const afterY = tokens[end + 2]
      // «dos y media», «uno y medio»: a whole and a half.
      if (next === 'y' && afterY !== undefined && HALF.has(afterY)) {
        const whole = wordsValue(run)
        if (whole !== null) found.add(whole + 0.5)
        index = end + 3
        continue
      }
      const value = wordsValue(run)
      if (value !== null) found.add(value)
      index = end + 1
      continue
    }
    index += 1
  }
  return found
}
