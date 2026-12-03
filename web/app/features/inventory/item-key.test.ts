import { describe, expect, it } from 'vitest'
import { normalizeItemKey } from '~/features/inventory/item-key'

describe('the key an item is grouped by', () => {
  it('lowercases, drops accents and collapses spaces', () => {
    expect(normalizeItemKey('  Cable   Dúplex ')).toBe('cable duplex')
  })

  it('takes plurals to the singular: «paneles» and «panel» are one item', () => {
    expect(normalizeItemKey('Paneles')).toBe('panel')
    expect(normalizeItemKey('panel')).toBe('panel')
    expect(normalizeItemKey('cables')).toBe('cable')
    expect(normalizeItemKey('tornillos')).toBe('tornillo')
    expect(normalizeItemKey('interruptores')).toBe('interruptor')
    expect(normalizeItemKey('lápices')).toBe('lapiz')
  })

  it('singularises every word of a name, and keeps the small connectors', () => {
    expect(normalizeItemKey('rollos de cable 35 mm')).toBe('rollo de cable 35 mm')
    expect(normalizeItemKey('Cajas de tornillos')).toBe('caja de tornillo')
  })

  it('leaves a word that merely ends in s alone when it is short or has no plural to take off', () => {
    expect(normalizeItemKey('gas')).toBe('gas')
    expect(normalizeItemKey('mes')).toBe('mes')
  })

  it('drops what is not a letter, a number or a space', () => {
    expect(normalizeItemKey('Tubo 1/2" (PVC)')).toBe('tubo 1 2 pvc')
  })

  it('is never empty for a name that has something in it', () => {
    expect(normalizeItemKey('M8')).toBe('m8')
  })
})
