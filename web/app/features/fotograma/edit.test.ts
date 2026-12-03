import { describe, expect, it } from 'vitest'
import { pointEditOf, retirementOf } from '~/features/fotograma/edit'

// What the admin sends when she renames, changes the hint of, retires or brings back a point.

const POINT = { name: 'Entrada', hint: 'Desde el portón' }

describe('pointEditOf', () => {
  it('sends only what changed, trimmed', () => {
    expect(pointEditOf(POINT, { name: '  Entrada principal ', hint: 'Desde el portón' })).toEqual({
      edit: { name: 'Entrada principal' },
    })
    expect(pointEditOf(POINT, { name: 'Entrada', hint: ' Mirando al río ' })).toEqual({
      edit: { hint: 'Mirando al río' },
    })
  })

  it('an emptied hint is no hint, and a point that had none keeps it', () => {
    expect(pointEditOf(POINT, { name: 'Entrada', hint: '   ' })).toEqual({ edit: { hint: null } })
    expect(pointEditOf({ name: 'Entrada', hint: null }, { name: 'Entrada', hint: '' })).toEqual({
      problem: 'No hay nada que cambiar.',
    })
  })

  it('has nothing to send when nothing changed', () => {
    expect(pointEditOf(POINT, { name: ' Entrada', hint: 'Desde el portón ' })).toEqual({
      problem: 'No hay nada que cambiar.',
    })
  })

  it('refuses a name that is empty or past 40 letters, and a hint past 80, in words', () => {
    expect(pointEditOf(POINT, { name: '  ', hint: 'Desde el portón' })).toEqual({ problem: 'Ponle un nombre al punto.' })
    expect(pointEditOf(POINT, { name: 'x'.repeat(41), hint: 'Desde el portón' })).toEqual({
      problem: 'El nombre admite hasta 40 letras.',
    })
    expect(pointEditOf(POINT, { name: 'Entrada', hint: 'x'.repeat(81) })).toEqual({
      problem: 'La pista admite hasta 80 letras.',
    })
  })
})

describe('retirementOf', () => {
  it('retires an active point and brings a retired one back', () => {
    expect(retirementOf({ retiredAt: null })).toEqual({ retired: true })
    expect(retirementOf({ retiredAt: '2026-12-01T00:00:00+00:00' })).toEqual({ retired: false })
  })
})
