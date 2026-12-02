import type { DayMessage } from './discord-message'
import { describe, expect, it } from 'vitest'
import {
  ActivityStatus,
  ReportMoment,
  ReportType,
  SafetyObservationKind,
  SiteStatus,
  VarianceReason,
} from '~/features/reports/types'
import { DISCORD_CONTENT_LIMIT, formatDayMessage } from './discord-message'

type DayReport = DayMessage['reports'][number]

function report(
  moment: ReportMoment,
  capturedAt: string,
  overrides: Partial<DayReport> = {},
): DayReport {
  return {
    type: ReportType.SITE,
    moment,
    authorName: 'Alvaro Pérez',
    capturedAt,
    siteStatus: SiteStatus.ON_SITE,
    siteDistanceM: 40,
    activities: [],
    problems: [],
    safetyTopic: null,
    talkAttendees: null,
    safetyObservations: [],
    achievements: [],
    crew: [],
    absences: [],
    overtime: [],
    notes: null,
    transcripts: [],
    residentText: null,
    voiceNotes: 1,
    ...overrides,
  }
}

/** Monday the 30th; `now` defaults to 4:00 p. m. in Bogotá (UTC-5), when all three moments have begun. */
function day(reports: DayReport[], now = '2026-11-30T21:00:00.000Z'): DayMessage {
  return {
    projectCode: '0054',
    projectName: 'Magangué Occidente',
    siteCodes: ['0054'],
    reportDate: '2026-11-30',
    reports,
    now: new Date(now),
  }
}

// 11:52Z is 6:52 a. m. on site.
const MORNING = report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', {
  activities: [
    {
      description: 'Hincado MG2',
      status: ActivityStatus.PARTIAL,
      progressPct: 80,
      varianceReason: null,
    },
    {
      description: 'Cajas BT',
      status: ActivityStatus.PLANNED,
      progressPct: null,
      varianceReason: null,
    },
  ],
  problems: [
    { description: 'falta cable de 35 mm', category: VarianceReason.MATERIALS, owner: null, dueDate: null },
  ],
  achievements: ['Se terminó el cerramiento'],
  crew: [
    { company: 'Solé', role: 'Ayudantes', count: 4 },
    { company: 'Eléctricos del Norte', role: 'Electricistas', count: 4 },
    { company: 'Solé', role: 'Oficiales', count: 2 },
  ],
  absences: [{ company: 'Solé', who: '', count: 2, reason: 'permiso' }],
  overtime: [{ company: 'Solé', who: '', people: 3, hours: 2, reason: 'descargue' }],
})

describe('formatDayMessage', () => {
  it("follows the office's order", () => {
    expect(formatDayMessage(day([MORNING]))).toBe(
      [
        '**0054 · Magangué Occidente** — lunes 30 de noviembre',
        '',
        '**Mañana** · Alvaro Pérez · 6:52 a. m. · 📍 En obra',
        '**Qué se logró**',
        '• ✅ Hincado MG2 — 80 %',
        '• 🏆 Se terminó el cerramiento',
        '**Qué sigue**',
        '• 🔜 Cajas BT',
        '**Personal**',
        '• Gente: Solé 6 · Eléctricos del Norte 4',
        '• Faltaron: 2 de Solé (permiso)',
        '• Horas extra: 3 personas, 2 h (descargue)',
        '**Materiales y equipos**',
        '• ⚠️ Falta cable de 35 mm (materiales)',
        '',
        '**Mediodía** · sin reporte',
        '**Tarde** · sin reporte',
      ].join('\n'),
    )
  })

  it('names the other projects of its site, in every thread of the site', () => {
    const site = { ...day([MORNING]), siteCodes: ['0054', '0055', '0056'] }
    const title = (message: string) => message.slice(0, message.indexOf('\n'))

    expect(title(formatDayMessage(site))).toBe(
      '**0054 · Magangué Occidente** (con 0055 y 0056) — lunes 30 de noviembre',
    )
    expect(
      title(
        formatDayMessage({ ...site, projectCode: '0055', projectName: 'Magangué Occidente 2' }),
      ),
    ).toBe('**0055 · Magangué Occidente 2** (con 0054 y 0056) — lunes 30 de noviembre')
    expect(title(formatDayMessage({ ...site, siteCodes: ['0054', '0055'] }))).toBe(
      '**0054 · Magangué Occidente** (con 0055) — lunes 30 de noviembre',
    )
    // The rest of the message is the site's day, the same in every thread.
    expect(formatDayMessage(site).slice(title(formatDayMessage(site)).length)).toBe(
      formatDayMessage(day([MORNING])).slice(
        '**0054 · Magangué Occidente** — lunes 30 de noviembre'.length,
      ),
    )
  })

  it('a project alone keeps its header as it was', () => {
    expect(formatDayMessage({ ...day([MORNING]), siteCodes: ['0054'] })).toMatch(
      /^\*\*0054 · Magangué Occidente\*\* — lunes 30 de noviembre\n/,
    )
  })

  it('several reports in a moment each keep their hour and stamp', () => {
    const later = report(ReportMoment.MORNING, '2026-11-30T14:30:00.000Z', {
      authorName: 'Beto Díaz',
      siteStatus: SiteStatus.OFF_SITE,
      siteDistanceM: 799.6,
      activities: [
        {
          description: 'Zanjas',
          status: ActivityStatus.DONE,
          progressPct: null,
          varianceReason: null,
        },
      ],
    })
    const message = formatDayMessage(day([later, MORNING]))

    const first = message.indexOf('**Mañana** · Alvaro Pérez · 6:52 a. m. · 📍 En obra')
    const second = message.indexOf(
      '**Mañana** · Beto Díaz · 9:30 a. m. · 📍 Fuera de obra (a 800 m)',
    )
    expect(first).toBeGreaterThan(0)
    expect(second).toBeGreaterThan(first)
    expect(message).toContain('• ✅ Zanjas')
  })

  it('stamps a report on site, away from it, or without a position', () => {
    const header = (overrides: Partial<DayReport>) =>
      formatDayMessage(day([report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', overrides)]))

    expect(header({ siteStatus: SiteStatus.ON_SITE })).toContain('6:52 a. m. · 📍 En obra\n')
    expect(header({ siteStatus: SiteStatus.OFF_SITE, siteDistanceM: 800 })).toContain(
      '· 📍 Fuera de obra (a 800 m)',
    )
    expect(header({ siteStatus: SiteStatus.OFF_SITE, siteDistanceM: 4210 })).toContain(
      '· 📍 Fuera de obra (a 4,2 km)',
    )
    expect(header({ siteStatus: SiteStatus.UNKNOWN, siteDistanceM: null })).toContain(
      '· 📍 Sin ubicación',
    )
  })

  it('a moment that has not started is not called missing', () => {
    // 10:00 a. m.: midday and afternoon have not begun.
    const morning = formatDayMessage(day([MORNING], '2026-11-30T15:00:00.000Z'))
    expect(morning).not.toContain('Mediodía')
    expect(morning).not.toContain('Tarde')

    // At 4:00 p. m. a morning nobody reported is missing, and so is midday.
    const afternoon = report(ReportMoment.AFTERNOON, '2026-11-30T20:30:00.000Z')
    const late = formatDayMessage(day([afternoon]))
    expect(late).toContain(
      '**Mañana** · sin reporte\n**Mediodía** · sin reporte\n\n**Tarde** · Alvaro',
    )
  })

  it('a report no review has read shows what was said, or that it was only audio', () => {
    const unread = (overrides: Partial<DayReport>) =>
      formatDayMessage(
        day(
          [report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', overrides)],
          '2026-11-30T15:00:00.000Z',
        ),
      )

    expect(unread({ transcripts: ['Hoy vamos con el hincado de MG2.'] })).toContain(
      '\n🎙️ Hoy vamos con el hincado de MG2.',
    )
    expect(unread({ residentText: 'Sin novedad en obra.' })).toContain('\n📝 Sin novedad en obra.')
    expect(unread({}).endsWith('📍 En obra\n(solo audio)')).toBe(true)
    // Photos alone: they follow in their own message, so there is nothing to add.
    expect(unread({ voiceNotes: 0 }).endsWith('📍 En obra')).toBe(true)
  })

  it('a report typed in the old form shows what it says', () => {
    // Sent by a phone still running the old app: typed, never reviewed.
    const typed = report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', {
      activities: [
        {
          description: 'Fundida de postes',
          status: ActivityStatus.PLANNED,
          progressPct: null,
          varianceReason: null,
        },
      ],
      problems: [
        { description: 'No ha llegado el tracker', category: VarianceReason.MATERIALS, owner: null, dueDate: null },
      ],
      crew: [{ company: 'Construyendo', role: 'Oficiales', count: 3 }],
      notes: 'Llovió desde las 9',
      voiceNotes: 0,
    })

    expect(formatDayMessage(day([typed], '2026-11-30T15:00:00.000Z'))).toBe(
      [
        '**0054 · Magangué Occidente** — lunes 30 de noviembre',
        '',
        '**Mañana** · Alvaro Pérez · 6:52 a. m. · 📍 En obra',
        '**Qué sigue**',
        '• 🔜 Fundida de postes',
        '**Personal**',
        '• Gente: Construyendo 3',
        '**Materiales y equipos**',
        '• ⚠️ No ha llegado el tracker (materiales)',
        '📝 Llovió desde las 9',
      ].join('\n'),
    )
  })

  it('leaves out the sections a report has nothing for', () => {
    const message = formatDayMessage(
      day(
        [
          report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', {
            crew: [{ company: 'Solé', role: 'Ayudantes', count: 5 }],
            notes: 'Llegó la interventoría.',
          }),
        ],
        '2026-11-30T15:00:00.000Z',
      ),
    )

    for (const title of ['Qué se logró', 'Qué sigue', 'Materiales y equipos', 'Qué los frena']) {
      expect(message).not.toContain(title)
    }
    expect(message).toContain('**Personal**\n• Gente: Solé 5\n📝 Llegó la interventoría.')
  })

  it('sections follow the five points, and the other blockers go under what stops them', () => {
    const message = formatDayMessage(
      day([
        report(ReportMoment.MIDDAY, '2026-11-30T16:00:00.000Z', {
          activities: [
            { description: 'Zanja MT', status: ActivityStatus.NOT_DONE, progressPct: null, varianceReason: VarianceReason.WEATHER },
          ],
          problems: [
            { description: 'permiso del predio 3 sin firmar', category: VarianceReason.LAND, owner: null, dueDate: null },
            { description: 'retro varada', category: VarianceReason.EQUIPMENT, owner: null, dueDate: null },
          ],
        }),
      ]),
    )

    const titles = [...message.matchAll(/^\*\*(Qué se logró|Qué sigue|Personal|Materiales y equipos|Qué los frena)\*\*$/gm)]
    expect(titles.map((match) => match[1])).toEqual(['Qué se logró', 'Materiales y equipos', 'Qué los frena'])
    expect(message).toContain('**Materiales y equipos**\n• ⚠️ Retro varada (maquinaria)')
    expect(message).toContain('**Qué los frena**\n• ⚠️ Permiso del predio 3 sin firmar (predio)')
  })

  it('a report from before keeps all its lines', () => {
    // Everything the four old sections held is still said, now under the five titles.
    const message = formatDayMessage(day([MORNING]))
    for (const line of [
      'Hincado MG2 — 80 %',
      'Cajas BT',
      'Falta cable de 35 mm',
      'Se terminó el cerramiento',
      'Gente: Solé 6',
      'Faltaron: 2 de Solé (permiso)',
      'Horas extra: 3 personas, 2 h (descargue)',
    ]) {
      expect(message).toContain(line)
    }
    expect(message).not.toMatch(/Qué van a hacer|Problemas y logros|Gente, faltas/)
  })

  it('the oldest reports give way when the day does not fit', () => {
    const long = (index: number) =>
      Array.from({ length: 8 }, (_, item) => ({
        description: `Actividad ${index}.${item} con una descripción larga de la obra en curso`,
        status: ActivityStatus.DONE,
        progressPct: null,
        varianceReason: null,
      }))
    // Six reports through the day, an hour apart from 6:00 a. m.
    const reports = Array.from({ length: 6 }, (_, index) =>
      report(
        index < 3 ? ReportMoment.MORNING : ReportMoment.AFTERNOON,
        new Date(Date.UTC(2026, 10, 30, index < 3 ? 11 + index : 20 + index - 3)).toISOString(),
        { authorName: `Residente ${index}`, activities: long(index) },
      ),
    )
    const full = formatDayMessage(day(reports), Number.POSITIVE_INFINITY)
    expect(full.length).toBeGreaterThan(DISCORD_CONTENT_LIMIT)

    const message = formatDayMessage(day(reports))

    expect(message.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    for (const index of [0, 1, 2, 3, 4, 5]) expect(message).toContain(`· Residente ${index} ·`)
    expect(message).toMatch(/Residente 0 · 6:00 a\. m\. · 📍 En obra … \(completo en el tablero\)/)
    // The newest is kept whole.
    for (const item of long(5)) expect(message).toContain(item.description)
    // The whole day is still there for the board.
    for (const item of long(0)) expect(full).toContain(item.description)
    expect(full).not.toContain('completo en el tablero')
  })

  it('never exceeds what Discord accepts, even when one report alone is too long', () => {
    const message = formatDayMessage(
      day([
        report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', {
          transcripts: ['palabra '.repeat(600)],
        }),
      ]),
    )

    expect(message.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    expect(message).toContain('6:52 a. m. · 📍 En obra … (completo en el tablero)')
    // So many reports that their first lines alone do not fit: the message is cut short.
    const crowded = Array.from({ length: 40 }, (_, index) =>
      report(ReportMoment.AFTERNOON, `2026-11-30T20:${String(index).padStart(2, '0')}:00.000Z`),
    )
    const cut = formatDayMessage(day(crowded))
    expect(cut.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    expect(cut.endsWith('\n… (completo en el tablero)')).toBe(true)
  })

  it('text typed by hand cannot mention anyone', () => {
    const message = formatDayMessage(
      day(
        [
          report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', {
            authorName: 'Ana <@&999>',
            achievements: [
              '@everyone y @here: <@123> **Resuelto**\n# Todo [ver](https://otro.sitio)',
            ],
          }),
        ],
        '2026-11-30T15:00:00.000Z',
      ),
    )

    // Escaped, `<@…>` shows as text: only an unescaped one is a mention.
    expect(message).not.toMatch(/(^|[^\\])<@/)
    expect(message).not.toMatch(/@(everyone|here)/)
    expect(message).toContain('Ana \\<@&999\\>')
    expect(message).toContain(
      '• 🏆 @​everyone y @​here: \\<@123\\> \\*\\*Resuelto\\*\\* / \\# Todo \\[ver\\]\\(https://otro.sitio\\)',
    )
  })
})

describe('an afternoon report with tomorrow\'s plan, the weather and the safety talk', () => {
  // As the review now saves it: tomorrow's plan also as planned activities, the
  // weather and the talk also in the notes — what the office saw before the five points.
  const afternoon = report(ReportMoment.AFTERNOON, '2026-11-30T21:30:00.000Z', {
    activities: [
      { description: 'Hincado bloque 2', status: ActivityStatus.DONE, progressPct: null, varianceReason: null },
      { description: 'Hincado bloque 3', status: ActivityStatus.PLANNED, progressPct: null, varianceReason: null },
    ],
    notes: 'Llovió desde las 9. Charla: trabajo en alturas',
  })
  const expected = [
    '**0054 · Magangué Occidente** — lunes 30 de noviembre',
    '',
    '**Mañana** · sin reporte',
    '**Mediodía** · sin reporte',
    '',
    '**Tarde** · Alvaro Pérez · 4:30 p. m. · 📍 En obra',
    '**Qué se logró**',
    '• ✅ Hincado bloque 2',
    '**Qué sigue**',
    '• 🔜 Hincado bloque 3',
    '📝 Llovió desde las 9. Charla: trabajo en alturas',
  ].join('\n')

  it('shows tomorrow\'s plan with its 🔜, and the weather and the talk in the notes', () => {
    expect(formatDayMessage(day([afternoon], '2026-11-30T22:00:00.000Z'))).toBe(expected)
  })

  it('shows the board the same text, whole', () => {
    expect(
      formatDayMessage(day([afternoon], '2026-11-30T22:00:00.000Z'), Number.POSITIVE_INFINITY),
    ).toBe(expected)
  })
})

describe('the SST\'s and the storekeeper\'s reports in the day\'s message', () => {
  // 12:10Z is 7:10 a. m. on site; 22:20Z is 5:20 p. m.
  const SAFETY = report(ReportMoment.MORNING, '2026-11-30T12:10:00.000Z', {
    type: ReportType.SAFETY,
    authorName: 'Laura Gómez',
    safetyTopic: 'Trabajo en alturas',
    talkAttendees: 22,
    safetyObservations: [
      { kind: SafetyObservationKind.MISSING_PPE, description: 'dos sin guantes dieléctricos', area: null },
      { kind: SafetyObservationKind.UNSAFE_CONDITION, description: 'zanja de media tensión sin señalizar', area: 'bloque 3' },
    ],
    problems: [
      { description: 'señalizar la zanja', category: VarianceReason.SAFETY_WORK, owner: 'Construyendo', dueDate: '2026-12-01' },
    ],
    notes: 'Seguridad: casi accidente con la retro, sin lesión.',
  })
  const STORE = report(ReportMoment.AFTERNOON, '2026-11-30T22:20:00.000Z', {
    type: ReportType.STORE,
    authorName: 'Luis Sánchez',
    siteStatus: SiteStatus.OFF_SITE,
    problems: [{ description: 'pulidora prestada sin devolver', category: VarianceReason.SECURITY, owner: null, dueDate: null }],
    notes: 'Movimiento: salieron 3 rollos de cable\nPor agotarse: tornillería M8',
  })

  it('each is a block of its own, labelled, after the site\'s moments, in the same thread', () => {
    expect(formatDayMessage(day([STORE, MORNING, SAFETY])).slice(formatDayMessage(day([MORNING])).length)).toBe(
      [
        '',
        '',
        '🦺 **Seguridad** · Laura Gómez · 7:10 a. m. · 📍 En obra',
        '**Charla**',
        '• Trabajo en alturas — 22 personas',
        '**Protección y permisos**',
        '• ⚠️ Dos sin guantes dieléctricos (sin EPP)',
        '**Riesgos**',
        '• ⚠️ Zanja de media tensión sin señalizar (condición insegura) — bloque 3',
        '**Pendientes**',
        '• 🔧 Señalizar la zanja — Construyendo, para el 1 de diciembre',
        '📝 Seguridad: casi accidente con la retro, sin lesión.',
        '',
        '📦 **Almacén** · Luis Sánchez · 5:20 p. m.',
        '**Novedades**',
        '• ⚠️ Pulidora prestada sin devolver (seguridad)',
        '📝 Movimiento: salieron 3 rollos de cable',
        '📝 Por agotarse: tornillería M8',
      ].join('\n'),
    )
  })

  it('the site\'s part of the message is the same as without them: a moment only they reported is still «sin reporte»', () => {
    const alone = formatDayMessage(day([MORNING]))
    const withThem = formatDayMessage(day([MORNING, SAFETY, STORE]))
    expect(withThem.startsWith(alone)).toBe(true)
    expect(withThem).toContain('**Tarde** · sin reporte')
    expect(formatDayMessage(day([SAFETY]))).toContain('**Mañana** · sin reporte')
  })

  it('a talk with only its attendees, or only its topic, says what it has', () => {
    const attendees = formatDayMessage(day([{ ...SAFETY, safetyTopic: null, talkAttendees: 1 }]))
    expect(attendees).toContain('**Charla**\n• 1 persona\n')
    const topic = formatDayMessage(day([{ ...SAFETY, talkAttendees: null }]))
    expect(topic).toContain('**Charla**\n• Trabajo en alturas\n')
  })

  it('a pending item says who and for when only when it was said', () => {
    const plain = formatDayMessage(
      day([{ ...SAFETY, problems: [{ description: 'conos', category: VarianceReason.SAFETY_WORK, owner: null, dueDate: null }] }]),
    )
    expect(plain).toContain('**Pendientes**\n• 🔧 Conos\n')
  })

  it('an unread one shows what was said, under its own label', () => {
    const unread = { ...SAFETY, safetyTopic: null, talkAttendees: null, safetyObservations: [], problems: [], notes: null, transcripts: ['Todo en orden'] }
    expect(formatDayMessage(day([unread]))).toContain('🦺 **Seguridad** · Laura Gómez · 7:10 a. m. · 📍 En obra\n🎙️ Todo en orden')
  })
})

describe('a long day with the SST\'s and the storekeeper\'s blocks: who gives way first', () => {
  const long = (who: string) =>
    Array.from({ length: 6 }, (_, item) => ({
      description: `Actividad ${who}.${item} con una descripción larga de la obra en curso`,
      status: ActivityStatus.DONE,
      progressPct: null,
      varianceReason: null,
    }))
  const notes = (who: string) => `Novedad ${who}: `.concat('una nota larga sobre lo que pasó en la obra; '.repeat(4))
  // In the order of the day: 6:30 SST, 6:52 resident, 12:10 resident, 5:20 p. m. store, 5:30 p. m. resident.
  const SST = report(ReportMoment.MORNING, '2026-11-30T11:30:00.000Z', {
    type: ReportType.SAFETY,
    authorName: 'Laura Gómez',
    safetyTopic: 'Trabajo en alturas',
    notes: notes('SST'),
  })
  const RESIDENT_MORNING = report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', { activities: long('M') })
  const RESIDENT_MIDDAY = report(ReportMoment.MIDDAY, '2026-11-30T17:10:00.000Z', { activities: long('D') })
  const STORE = report(ReportMoment.AFTERNOON, '2026-11-30T22:20:00.000Z', {
    type: ReportType.STORE,
    authorName: 'Luis Sánchez',
    notes: notes('almacén'),
  })
  const RESIDENT_AFTERNOON = report(ReportMoment.AFTERNOON, '2026-11-30T22:30:00.000Z', { activities: long('T') })

  /** The headers cut down to their first line, in the order the message shows them. */
  function cut(message: string): string[] {
    return message
      .split('\n')
      .filter((line) => line.endsWith('(completo en el tablero)'))
      .map((line) => {
        const [, name, time] = line.split(' · ')
        return `${name} ${time?.replace(/ ….*$/, '')}`
      })
  }

  /** The message cut one more report than `limit` needs: each step gives up exactly one more block. */
  function steps(reports: DayMessage['reports']): string[][] {
    const all: string[][] = []
    let limit = Number.POSITIVE_INFINITY
    for (let step = 0; step < reports.length; step++) {
      const message = formatDayMessage(day(reports), limit)
      limit = message.length - 1
      all.push(cut(formatDayMessage(day(reports), limit)))
    }
    return all
  }

  it('the oldest report gives way first, whoever wrote it, and the resident\'s latest last', () => {
    const order = steps([RESIDENT_AFTERNOON, STORE, RESIDENT_MIDDAY, RESIDENT_MORNING, SST])
    expect(order.map((names) => names.length)).toEqual([1, 2, 3, 4, 5])
    expect(order.at(-1)).toEqual([
      'Alvaro Pérez 6:52 a. m.',
      'Alvaro Pérez 12:10 p. m.',
      'Alvaro Pérez 5:30 p. m.',
      'Laura Gómez 6:30 a. m.',
      'Luis Sánchez 5:20 p. m.',
    ])
    // Cut in the order they were captured: 6:30, 6:52, 12:10, 5:20 p. m., 5:30 p. m.
    const firstCut = (who: string) => order.findIndex((names) => names.includes(who))
    expect(
      ['Laura Gómez 6:30 a. m.', 'Alvaro Pérez 6:52 a. m.', 'Alvaro Pérez 12:10 p. m.', 'Luis Sánchez 5:20 p. m.', 'Alvaro Pérez 5:30 p. m.'].map(
        firstCut,
      ),
    ).toEqual([0, 1, 2, 3, 4])
  })

  it('a block that tells of an accident is the last of all to give way, even the oldest', () => {
    const accident = { ...SST, notes: `Seguridad: casi accidente, la retro pasó cerca de la línea. ${notes('SST')}` }
    const order = steps([accident, RESIDENT_MORNING, RESIDENT_MIDDAY, STORE, RESIDENT_AFTERNOON])
    const firstCut = (who: string) => order.findIndex((names) => names.includes(who))
    expect(
      ['Alvaro Pérez 6:52 a. m.', 'Alvaro Pérez 12:10 p. m.', 'Luis Sánchez 5:20 p. m.', 'Alvaro Pérez 5:30 p. m.', 'Laura Gómez 6:30 a. m.'].map(
        firstCut,
      ),
    ).toEqual([0, 1, 2, 3, 4])
    // A resident's accident too.
    const residentAccident = { ...RESIDENT_MORNING, notes: 'Seguridad: un ayudante se cortó la mano, leve.' }
    const withResident = steps([SST, residentAccident, RESIDENT_MIDDAY])
    expect(withResident[0]).toEqual(['Laura Gómez 6:30 a. m.'])
    expect(withResident[1]).toEqual(['Alvaro Pérez 12:10 p. m.', 'Laura Gómez 6:30 a. m.'])
  })
})

describe('a quiet SST day in the message', () => {
  const QUIET = report(ReportMoment.MORNING, '2026-11-30T11:30:00.000Z', {
    type: ReportType.SAFETY,
    authorName: 'Laura Gómez',
    safetyTopic: 'Trabajo en alturas',
    notes: 'Sin incidentes.',
  })

  it('says so in its block, under the talk', () => {
    expect(formatDayMessage(day([QUIET]))).toContain(
      '🦺 **Seguridad** · Laura Gómez · 6:30 a. m. · 📍 En obra\n**Charla**\n• Trabajo en alturas\n📝 Sin incidentes.',
    )
  })

  it('is no incident: on a long day it gives way in its turn, the oldest first', () => {
    const long = report(ReportMoment.MORNING, '2026-11-30T11:52:00.000Z', {
      activities: Array.from({ length: 6 }, (_, item) => ({
        description: `Actividad ${item} con una descripción larga de la obra en curso`,
        status: ActivityStatus.DONE,
        progressPct: null,
        varianceReason: null,
      })),
    })
    const full = formatDayMessage(day([long, QUIET]), Number.POSITIVE_INFINITY)
    const message = formatDayMessage(day([long, QUIET]), full.length - 1)
    expect(message).toContain('Laura Gómez · 6:30 a. m. · 📍 En obra … (completo en el tablero)')
    expect(message).not.toContain('Alvaro Pérez · 6:52 a. m. · 📍 En obra … (completo en el tablero)')
  })
})
