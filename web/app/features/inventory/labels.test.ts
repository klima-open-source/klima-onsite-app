import { describe, expect, it } from 'vitest'
import { kindLine, quantityLabel, unitName } from '~/features/inventory/labels'
import { AdjustDirection, InventoryUnit, MovementKind } from '~/features/inventory/types'

describe('how a movement is said', () => {
  it('names the kind in words, and which way an adjustment goes', () => {
    expect(kindLine(MovementKind.IN, null)).toBe('Entrada')
    expect(kindLine(MovementKind.RETURN, null)).toBe('Devolución')
    expect(kindLine(MovementKind.ADJUST, AdjustDirection.SUBTRACT)).toBe('Ajuste que resta')
    expect(kindLine(MovementKind.ADJUST, AdjustDirection.ADD)).toBe('Ajuste que suma')
  })

  it('says the quantity with its unit, singular only for exactly one', () => {
    expect(quantityLabel(40, InventoryUnit.UNIT, null)).toBe('40 unidades')
    expect(quantityLabel(1, InventoryUnit.BOX, null)).toBe('1 caja')
    expect(quantityLabel(0.5, InventoryUnit.BOX, null)).toBe('0,5 cajas')
    expect(quantityLabel(2, InventoryUnit.PAIR, null)).toBe('2 pares')
    expect(quantityLabel(6, InventoryUnit.OTHER, 'cuñete')).toBe('6 cuñete')
  })

  it('never makes up a number: a missing quantity says it is missing', () => {
    expect(quantityLabel(null, InventoryUnit.UNIT, null)).toBe('Falta la cantidad')
  })

  it('names a unit for a list', () => {
    expect(unitName(InventoryUnit.ROLL, null)).toBe('rollo')
    expect(unitName(InventoryUnit.OTHER, 'galón')).toBe('galón')
  })
})
