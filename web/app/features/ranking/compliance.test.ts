import type { ComplianceRow } from '~/features/ranking/types'
import { describe, expect, it } from 'vitest'
import { sortCompliance, streakLine, WEEKLY_POSSIBLE } from '~/features/ranking/compliance'
import { ReportMoment } from '~/features/reports/types'

const { MORNING, MIDDAY, AFTERNOON } = ReportMoment

function row(fullName: string, overrides: Partial<ComplianceRow> = {}): ComplianceRow {
  return {
    userId: `u-${fullName}`,
    fullName,
    projectCode: '0054',
    covered: 0,
    possible: WEEKLY_POSSIBLE,
    streak: 0,
    todayMoments: [],
    ...overrides,
  }
}

describe('WEEKLY_POSSIBLE', () => {
  it('is three moments a day, Monday to Saturday', () => {
    expect(WEEKLY_POSSIBLE).toBe(18)
  })
})

describe('sortCompliance', () => {
  it('orders by moments covered, then streak, then name', () => {
    const rows = [
      row('Úrsula', { covered: 9, streak: 1 }),
      row('Beto', { covered: 12, streak: 0 }),
      row('Álvaro', { covered: 9, streak: 1 }),
      row('Carla', { covered: 9, streak: 3 }),
      row('Ana', { covered: 4, streak: 4 }),
    ]

    expect(sortCompliance(rows).map((entry) => entry.fullName)).toEqual([
      'Beto',
      'Carla',
      'Álvaro',
      'Úrsula',
      'Ana',
    ])
  })

  it('leaves the list it was given as it was', () => {
    const rows = [row('Beto', { covered: 1 }), row('Ana', { covered: 2 })]

    sortCompliance(rows)

    expect(rows.map((entry) => entry.fullName)).toEqual(['Beto', 'Ana'])
  })
})

describe('streakLine', () => {
  it('says the day is complete, with the streak, once the three moments are in', () => {
    expect(streakLine({ streak: 4, todayMoments: [MORNING, MIDDAY, AFTERNOON] })).toBe(
      'Día completo. Racha: 4 días completos.',
    )
  })

  it('says one complete day in the singular', () => {
    expect(streakLine({ streak: 1, todayMoments: [MORNING, MIDDAY, AFTERNOON] })).toBe(
      'Día completo. Racha: 1 día completo.',
    )
  })

  it('counts a day half done, with the streak it keeps', () => {
    expect(streakLine({ streak: 2, todayMoments: [MORNING, MIDDAY] })).toBe(
      'Hoy llevas 2 de 3. Racha: 2 días completos.',
    )
    expect(streakLine({ streak: 1, todayMoments: [MORNING] })).toBe(
      'Hoy llevas 1 de 3. Racha: 1 día completo.',
    )
  })

  it('says only how the day goes when there is no streak', () => {
    expect(streakLine({ streak: 0, todayMoments: [AFTERNOON] })).toBe('Hoy llevas 1 de 3.')
    expect(streakLine({ streak: 0, todayMoments: [] })).toBe('Hoy llevas 0 de 3.')
  })
})
