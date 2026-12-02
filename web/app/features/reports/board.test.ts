import type { BoardMomentRow, BoardRow } from '~/features/reports/types'
import { describe, expect, it } from 'vitest'
import { Region } from '~/features/assignments/types'
import {
  boardLabel,
  dropIdleOperatingFarms,
  filterByRegion,
  missingMoments,
  sortBoard,
  toBoardRows,
} from '~/features/reports/board'
import { ReportMoment, SiteStatus } from '~/features/reports/types'

const { MORNING, MIDDAY, AFTERNOON } = ReportMoment

/** Monday the 30th at 12:30 p. m. in Bogotá (UTC-5): the morning and midday have begun. */
const NOON = new Date('2026-11-30T17:30:00.000Z')

function dbRow(overrides: Partial<BoardMomentRow>): BoardMomentRow {
  return {
    projectId: 'p-0054',
    code: '0054',
    name: 'Magangué Occidente',
    region: Region.SABANA_COSTA,
    assignees: ['Alvaro Pérez'],
    moment: null,
    reports: 0,
    lastAt: null,
    lastBy: null,
    lastSiteStatus: null,
    openBlockers: [],
    siteCodes: ['0054'],
    safetyPendings: [],
    ...overrides,
  }
}

function row(code: string, overrides: Partial<BoardRow> = {}): BoardRow {
  return {
    projectId: `p-${code}`,
    code,
    name: `Obra ${code}`,
    region: Region.SABANA_COSTA,
    assignees: ['Alvaro Pérez'],
    moments: { [MORNING]: null, [MIDDAY]: null, [AFTERNOON]: null },
    openBlockers: [],
    siteCodes: [code],
    safetyPendings: [],
    ...overrides,
  }
}

const SENT = {
  reports: 1,
  lastAt: '2026-11-30T12:00:00.000Z',
  lastBy: 'Alvaro Pérez',
  siteStatus: SiteStatus.ON_SITE,
}

describe('toBoardRows', () => {
  it("puts a project's moments on one row, and a project without reports on one too", () => {
    const rows = toBoardRows([
      dbRow({
        moment: MORNING,
        reports: 2,
        lastAt: '2026-11-30T14:30:00+00:00',
        lastBy: 'Alvaro Pérez',
        lastSiteStatus: SiteStatus.UNKNOWN,
        openBlockers: ['Falta cable de 35 mm'],
      }),
      dbRow({
        moment: AFTERNOON,
        reports: 1,
        lastAt: '2026-11-30T21:00:00+00:00',
        lastBy: 'Beto Díaz',
        lastSiteStatus: SiteStatus.ON_SITE,
        openBlockers: ['Falta cable de 35 mm'],
      }),
      dbRow({
        projectId: 'p-0063',
        code: '0063',
        name: 'Girón Occidente',
        region: null,
        assignees: [],
        siteCodes: ['0063'],
      }),
    ])

    expect(rows).toEqual([
      {
        projectId: 'p-0054',
        code: '0054',
        name: 'Magangué Occidente',
        region: Region.SABANA_COSTA,
        assignees: ['Alvaro Pérez'],
        moments: {
          [MORNING]: {
            reports: 2,
            lastAt: '2026-11-30T14:30:00+00:00',
            lastBy: 'Alvaro Pérez',
            siteStatus: SiteStatus.UNKNOWN,
          },
          [MIDDAY]: null,
          [AFTERNOON]: {
            reports: 1,
            lastAt: '2026-11-30T21:00:00+00:00',
            lastBy: 'Beto Díaz',
            siteStatus: SiteStatus.ON_SITE,
          },
        },
        openBlockers: ['Falta cable de 35 mm'],
        siteCodes: ['0054'],
        safetyPendings: [],
      },
      {
        projectId: 'p-0063',
        code: '0063',
        name: 'Girón Occidente',
        region: null,
        assignees: [],
        moments: { [MORNING]: null, [MIDDAY]: null, [AFTERNOON]: null },
        openBlockers: [],
        siteCodes: ['0063'],
        safetyPendings: [],
      },
    ])
  })

  it('a site is one row, named by its lowest code, with every code', () => {
    const site = ['0054', '0055', '0056']
    const [row] = toBoardRows([
      dbRow({
        moment: MORNING,
        reports: 1,
        lastAt: '2026-11-30T12:00:00+00:00',
        lastBy: 'Ana',
        lastSiteStatus: SiteStatus.ON_SITE,
        siteCodes: site,
      }),
      dbRow({
        moment: MIDDAY,
        reports: 2,
        lastAt: '2026-11-30T17:00:00+00:00',
        lastBy: 'Beto',
        lastSiteStatus: SiteStatus.ON_SITE,
        siteCodes: site,
      }),
    ])

    expect(row?.siteCodes).toEqual(site)
    expect(row?.moments[MIDDAY]?.lastBy).toBe('Beto')
    expect(boardLabel(row!)).toBe('Magangué Occidente · 0054, 0055, 0056')
  })
})

describe('boardLabel', () => {
  it('a project alone is its code and name', () => {
    expect(boardLabel(row('0054', { name: 'Magangué Occidente' }))).toBe(
      '0054 · Magangué Occidente',
    )
  })

  it('a site is its common name and every code', () => {
    expect(
      boardLabel(row('0054', { name: 'Magangué Occidente', siteCodes: ['0054', '0055'] })),
    ).toBe('Magangué Occidente · 0054, 0055')
  })
})

describe('sortBoard', () => {
  it('projects missing a moment that already started come first', () => {
    const complete = row('0010', {
      moments: { [MORNING]: SENT, [MIDDAY]: SENT, [AFTERNOON]: null },
    })
    const noMidday = row('0090', {
      moments: { [MORNING]: SENT, [MIDDAY]: null, [AFTERNOON]: null },
    })
    const nothing = row('0050')

    expect(sortBoard([complete, noMidday, nothing], NOON).map((item) => item.code)).toEqual([
      '0050',
      '0090',
      '0010',
    ])
    // At 9:00 a. m. midday has not begun: only the one without a morning report is missing.
    expect(
      sortBoard([complete, noMidday, nothing], new Date('2026-11-30T14:00:00.000Z')).map(
        (item) => item.code,
      ),
    ).toEqual(['0050', '0010', '0090'])
  })

  it('a project with nobody assigned is never missing', () => {
    const empty = row('0001', { assignees: [] })
    const staffed = row('0099')

    expect(missingMoments(empty, '2026-11-30', NOON)).toEqual([])
    expect(missingMoments(staffed, '2026-11-30', NOON)).toEqual([MORNING, MIDDAY])
    expect(sortBoard([empty, staffed], NOON).map((item) => item.code)).toEqual(['0099', '0001'])
  })

  it("reads a past day's board as a day that is over", () => {
    const staffed = row('0099', { moments: { [MORNING]: SENT, [MIDDAY]: SENT, [AFTERNOON]: null } })

    expect(missingMoments(staffed, '2026-11-27', NOON)).toEqual([AFTERNOON])
    expect(missingMoments(staffed, '2026-12-01', NOON)).toEqual([])
  })
})

describe('filterByRegion', () => {
  it("keeps a region's sites as rows", () => {
    const site = row('0054', { siteCodes: ['0054', '0055'] })
    expect(
      filterByRegion([site, row('0063', { region: Region.SANTANDER })], Region.SABANA_COSTA),
    ).toEqual([site])
  })

  const rows = [
    row('0054'),
    row('0063', { region: Region.SANTANDER }),
    row('0100', { region: null }),
  ]

  it('returns every project when no region is chosen', () => {
    expect(filterByRegion(rows, null)).toEqual(rows)
  })

  it("keeps a region's projects", () => {
    expect(filterByRegion(rows, Region.SANTANDER).map((item) => item.code)).toEqual(['0063'])
  })
})

describe('dropIdleOperatingFarms', () => {
  const operating = new Set(['0071', '0072', '0073'])

  it('an operating farm with nobody and no report today is left out', () => {
    const rows = [row('0054'), row('0071', { assignees: [] })]
    expect(dropIdleOperatingFarms(rows, operating).map((r) => r.code)).toEqual(['0054'])
  })

  it('one with a resident or a report stays', () => {
    const reported = row('0072', {
      assignees: [],
      moments: { [MORNING]: { ...SENT }, [MIDDAY]: null, [AFTERNOON]: null },
    })
    const staffed = row('0073', { assignees: ['Alvaro Pérez'] })
    const idle = row('0071', { assignees: [] })
    expect(dropIdleOperatingFarms([idle, reported, staffed], operating).map((r) => r.code)).toEqual([
      '0072',
      '0073',
    ])
  })

  it('a project with nobody that is not operating stays: the board shows it as always', () => {
    const rows = [row('0054', { assignees: [] })]
    expect(dropIdleOperatingFarms(rows, operating)).toEqual(rows)
  })

  it('a terrain goes only when every project of it is such a farm', () => {
    const mixed = row('0054', { assignees: [], siteCodes: ['0054', '0071'] })
    const farms = row('0071', { assignees: [], siteCodes: ['0071', '0072'] })
    expect(dropIdleOperatingFarms([mixed, farms], operating).map((r) => r.code)).toEqual(['0054'])
  })
})

describe('the SST\'s pending items on the board', () => {
  it('a terrain carries its open pending items of safety, apart from what stops the work', () => {
    const [row] = toBoardRows([
      dbRow({ openBlockers: ['Falta cable de 35 mm'], safetyPendings: ['señalizar la zanja'] }),
    ])
    expect(row).toMatchObject({ openBlockers: ['Falta cable de 35 mm'], safetyPendings: ['señalizar la zanja'] })
  })
})
