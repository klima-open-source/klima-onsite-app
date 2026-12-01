import { describe, expect, it } from 'vitest'
import { OvertimeSchema } from '~/features/reports/schemas'
import { lenientList, rowsOfLastRead } from '~~/server/utils/reports-repository'

const VALID = { company: 'Solé', who: 'oficiales', people: 4, hours: 2, reason: null }

describe('lenientList', () => {
  const schema = lenientList(OvertimeSchema)

  it('keeps the items that fit and drops the ones that do not', () => {
    expect(schema.parse([VALID, { company: '', people: 'x' }, null])).toEqual([VALID])
  })

  it('reads anything that is not a list as empty, instead of failing the day', () => {
    expect(schema.parse({ company: 'Solé' })).toEqual([])
    expect(schema.parse(null)).toEqual([])
  })
})

describe('rowsOfLastRead', () => {
  const row = (id: number, at: string) => ({
    solarverso_id: id,
    solarverso_snapshot: {},
    solarverso_synced_at: at,
  })

  it('keeps only the projects the newest read reached', () => {
    const rows = [
      row(1, '2026-11-30T09:00:00+00:00'),
      row(2, '2026-11-30T09:00:00+00:00'),
      row(3, '2026-11-29T09:00:00+00:00'),
    ]
    expect(rowsOfLastRead(rows).map((r) => r.solarverso_id)).toEqual([1, 2])
  })

  it('is empty when nothing was ever read', () => {
    expect(rowsOfLastRead([])).toEqual([])
  })
})
