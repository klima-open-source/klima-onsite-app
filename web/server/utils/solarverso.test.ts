import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { compareEdt, fetchSolarversoReport, parseProjectReport } from '~~/server/utils/solarverso'

// The shape of the report as Solarverso answered it (values illustrative); everything else is made up to be odd.
const REPORT = {
  message: null,
  error: null,
  status: true,
  result: {
    fpo: '2027-03-04',
    project_progress: 32.51,
    supplies: {
      Shelter: 'Booking, sin fecha de llegada definida',
      Paneles: 'En zona franca, llegada al proyecto 2026-12-04',
      Inversores: 'Buscando Booking, llegada al proyecto 2026-12-17',
    },
    activities_percentage: [
      { title: 'Estado de ingeniería', items: [{ name: 'Ingeniería civil de detalle', percentage: 100, edt: '3.1' }] },
      {
        title: 'Estado de construcción',
        items: [
          { name: 'Instalación DC', percentage: 0, edt: '6.3.2' },
          { name: 'Cimentaciones', percentage: 39, edt: '6.1.6' },
          { name: 'Obra civil', percentage: 100, edt: '6.1.10' },
          { name: 'Montaje de estructura', percentage: 12.5, edt: '6.1.7' },
        ],
      },
    ],
    procedures_status: { RETIE: 'x' },
    policy: [{ a: 1 }],
    evidence: 'https://example.test/x',
  },
}

describe('parseProjectReport', () => {
  it('keeps the construction activities by breakdown number, numerically and segment by segment', () => {
    const report = parseProjectReport(REPORT)
    expect(report?.activities.map((a) => a.edt)).toEqual(['6.1.6', '6.1.7', '6.1.10', '6.3.2'])
    expect(report?.activities[0]).toEqual({ name: 'Cimentaciones', edt: '6.1.6', progress: 39 })
  })

  it('leaves the engineering group, the procedures, the policy and the evidence out', () => {
    const text = JSON.stringify(parseProjectReport(REPORT))
    expect(text).not.toContain('Ingeniería civil')
    expect(text).not.toMatch(/RETIE|example\.test|policy/)
  })

  it('takes the planned operation date, the progress and the supplies by name', () => {
    expect(parseProjectReport(REPORT)).toMatchObject({
      plannedOperationDate: '2027-03-04',
      progress: 32.51,
      supplies: [
        { name: 'Inversores', text: 'Buscando Booking, llegada al proyecto 2026-12-17' },
        { name: 'Paneles', text: 'En zona franca, llegada al proyecto 2026-12-04' },
        { name: 'Shelter', text: 'Booking, sin fecha de llegada definida' },
      ],
    })
  })

  it('clamps percentages to 0–100, trims and caps text, and skips what does not fit', () => {
    const report = parseProjectReport({
      result: {
        fpo: 'mañana',
        project_progress: 140,
        supplies: { '  Paneles  ': `  ${'x'.repeat(500)}  `, Vacío: '   ', Número: 4 },
        activities_percentage: [
          null,
          'x',
          {
            title: ' ESTADO DE CONSTRUCCIÓN ',
            items: [
              { name: '  Zanjas  ', percentage: 250, edt: '6.2' },
              { name: 'Negativa', percentage: -4, edt: '6.1' },
              { name: 'Sin número', percentage: 'x', edt: '6.3' },
              { name: '', percentage: 5, edt: '6.4' },
              { name: 'Edt rara', percentage: 5, edt: 'abc' },
              7,
            ],
          },
        ],
      },
    })
    expect(report?.plannedOperationDate).toBeNull()
    expect(report?.progress).toBe(100)
    expect(report?.supplies).toHaveLength(1)
    expect(report?.supplies[0]?.name).toBe('Paneles')
    expect(report?.supplies[0]?.text.length).toBeLessThanOrEqual(240)
    expect(report?.activities).toEqual([
      { name: 'Negativa', edt: '6.1', progress: 0 },
      { name: 'Zanjas', edt: '6.2', progress: 100 },
      { name: 'Edt rara', edt: '', progress: 5 },
    ])
  })

  it('a part of the wrong type is left out, the others stay, and nothing throws', () => {
    expect(
      parseProjectReport({ result: { fpo: 5, project_progress: 'x', supplies: [], activities_percentage: 'x' } }),
    ).toEqual({ plannedOperationDate: null, progress: null, activities: [], supplies: [] })
  })

  it.each([[null], [undefined], ['x'], [[]], [{}], [{ result: null }], [{ result: [] }]])(
    'with nothing to read (%j) answers null',
    (raw) => {
      expect(parseProjectReport(raw)).toBeNull()
    },
  )
})

describe('compareEdt', () => {
  it('compares each segment as a number, a shorter one first, and one without a number last', () => {
    const sorted = ['6.10', '6.2', '', '6', '6.2.1', '5.9'].toSorted(compareEdt)
    expect(sorted).toEqual(['5.9', '6', '6.2', '6.2.1', '6.10', ''])
  })
})

describe('fetchSolarversoReport', () => {
  const fetcher = vi.fn()
  beforeEach(() => {
    fetcher.mockReset()
    vi.stubGlobal('$fetch', fetcher)
    vi.stubGlobal('useRuntimeConfig', () => ({
      solarversoApiUrl: 'https://solarverso.test/api',
      solarversoAuthUrl: 'https://solarverso.test/auth',
      solarversoUsername: 'u',
      solarversoPassword: 'p',
    }))
  })

  it('reads the project’s report with the account’s token and parses it', async () => {
    fetcher.mockImplementation(async (url: string) =>
      url === 'https://solarverso.test/auth' ? { access: 'token' } : REPORT,
    )

    const report = await fetchSolarversoReport({} as H3Event, 197)

    expect(report?.plannedOperationDate).toBe('2027-03-04')
    const call = fetcher.mock.calls.find(([url]) => String(url).includes('report_project'))
    expect(call?.[0]).toBe('/project/197/activities/report_project/')
    expect(call?.[1]).toMatchObject({
      baseURL: 'https://solarverso.test/api',
      headers: { Authorization: 'Bearer token' },
    })
  })

  it('lets a refusal throw, for the sync to log and keep what it had', async () => {
    fetcher.mockImplementation(async (url: string) => {
      if (url === 'https://solarverso.test/auth') return { access: 'token' }
      throw Object.assign(new Error('no'), { response: { status: 404 } })
    })
    await expect(fetchSolarversoReport({} as H3Event, 197)).rejects.toThrow('no')
  })
})
