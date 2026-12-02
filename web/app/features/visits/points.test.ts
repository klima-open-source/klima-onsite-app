import { describe, expect, it } from 'vitest'
import { VISIT_POINT_LABELS, VISIT_POINTS, VisitPoint } from '~/features/visits/points'

describe('the five points of a visit', () => {
  it('are asked in the order of the design, each with its label', () => {
    expect(VISIT_POINTS).toEqual(['motivo', 'trabajo', 'novedades', 'equipos', 'personas'])
    expect(VISIT_POINTS.map((point) => VISIT_POINT_LABELS[point])).toEqual([
      'A qué viniste',
      'Qué hiciste',
      'Qué encontraste: daños o faltantes',
      'Equipos o materiales que sacaste o pusiste',
      'Quién más estaba',
    ])
  })

  it('are all of the enum and nothing else', () => {
    expect([...VISIT_POINTS].sort()).toEqual(Object.values(VisitPoint).sort())
  })

  it('never ask about a place', () => {
    for (const label of Object.values(VISIT_POINT_LABELS)) {
      expect(label).not.toMatch(/ubicaci|distancia|gps|lejos|fuera de la granja|monitor|vigil/i)
    }
  })
})
