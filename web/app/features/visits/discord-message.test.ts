import type { VisitMessage } from './discord-message'
import type { VisitExtraction } from '~/features/visits/extraction'
import { describe, expect, it } from 'vitest'
import { DISCORD_CONTENT_LIMIT } from '~/features/reports/discord-message'
import { EquipmentMove, FindingKind, VisitMotive, WorkState } from '~/features/visits/extraction'
import { VisitCloseReason } from '~/features/visits/types'
import { formatVisitFilesCaption, formatVisitMessage } from './discord-message'

const NOTHING: VisitExtraction = { motive: null, work: [], findings: [], equipment: [], people: [], notes: null }

/** The visit of the design's example: Tuesday, 8:12 a. m. to 10:47 a. m. in Bogotá (UTC-5). */
const FULL: VisitExtraction = {
  motive: { kind: VisitMotive.CORRECTIVE, text: 'El inversor 2 no arrancaba' },
  work: [
    { description: 'Cambió el fusible del string 4', state: WorkState.DONE },
    { description: 'Revisar el string 7', state: WorkState.PENDING },
  ],
  findings: [{ kind: FindingKind.MISSING, description: '12 metros de cable de 6 mm', equipment: 'bandeja norte' }],
  equipment: [
    { move: EquipmentMove.REMOVED, description: 'módulo de 550 W', quantity: 2, serial: null, destination: 'bodega Sincelejo' },
    { move: EquipmentMove.INSTALLED, description: 'fusible de 15 A', quantity: 1, serial: null, destination: null },
  ],
  people: [{ name: 'Pedro', company: 'Seguridad Atlas', role: 'vigilante' }],
  notes: null,
}

function message(changes: Partial<VisitMessage> = {}): VisitMessage {
  return {
    farmLabel: '0054 · Magangué Occidente',
    technicianName: 'Juan Pérez',
    openedAt: '2026-12-01T13:12:00.000Z',
    closedAt: '2026-12-01T15:47:00.000Z',
    closeReason: VisitCloseReason.TECHNICIAN,
    extraction: FULL,
    transcripts: [],
    typedText: null,
    voiceNotes: 0,
    hasAnything: true,
    filesPending: false,
    ...changes,
  }
}

describe('formatVisitMessage', () => {
  it('follows the order of the design', () => {
    expect(formatVisitMessage(message())).toBe(
      [
        '🛠️ **Visita de O&M** · 0054 · Magangué Occidente',
        'Juan Pérez · martes 1 de diciembre · 8:12 a. m. – 10:47 a. m. (2 h 35 min)',
        '**A qué vino:** Correctivo — el inversor 2 no arrancaba',
        '**Qué hizo**',
        '• ✅ Cambió el fusible del string 4',
        '• 🔜 Revisar el string 7',
        '**Qué encontró**',
        '• ⚠️ Faltante: 12 metros de cable de 6 mm (bandeja norte)',
        '**Equipos y materiales**',
        '• ↘️ Retiró: 2 × módulo de 550 W → bodega Sincelejo',
        '• ↗️ Instaló: 1 × fusible de 15 A',
        '**Quién más estaba:** 1 persona: vigilante de Seguridad Atlas',
      ].join('\n'),
    )
  })

  it('a theft or an act of vandalism has its own mark, and a section with nothing is not there', () => {
    const text = formatVisitMessage(
      message({
        extraction: {
          ...NOTHING,
          findings: [
            { kind: FindingKind.THEFT, description: 'Se llevaron el cable', equipment: null },
            { kind: FindingKind.VANDALISM, description: 'Rayaron la cerca', equipment: null },
            { kind: FindingKind.DAMAGE, description: 'Cerca caída', equipment: null },
          ],
        },
      }),
    )

    expect(text).toContain('• 🚨 Robo: Se llevaron el cable')
    expect(text).toContain('• 🚨 Vandalismo: Rayaron la cerca')
    expect(text).toContain('• ⚠️ Daño: Cerca caída')
    expect(text).not.toMatch(/Qué hizo|Equipos y materiales|Quién más estaba|A qué vino/)
  })

  it('the visit message never mentions a place', () => {
    const everything = formatVisitMessage(
      message({
        extraction: {
          motive: { kind: VisitMotive.INSPECTION, text: 'Revisión general' },
          work: [{ description: 'Limpió los módulos', state: WorkState.DONE }],
          findings: [{ kind: FindingKind.DAMAGE, description: 'Cerca caída', equipment: null }],
          equipment: [{ move: EquipmentMove.MOVED, description: 'inversor', quantity: 1, serial: 'S-1', destination: 'bodega' }],
          people: [{ name: 'Pedro', company: null, role: null }],
          notes: 'Todo en orden',
        },
      }),
    )
    for (const text of [everything, formatVisitMessage(message({ closeReason: VisitCloseReason.AUTOMATIC })), formatVisitMessage(message({ extraction: null, hasAnything: false }))]) {
      expect(text).not.toMatch(/📍|km| m de|ubicaci|lejos|cerca de|fuera|coordenad|\d+\.\d{4,}|alerta|lectura|GPS|reloj/i)
    }
  })

  it('a visit with nothing said says Sin reporte', () => {
    const text = formatVisitMessage(message({ extraction: null, hasAnything: false }))

    expect(text.split('\n')).toEqual([
      '🛠️ **Visita de O&M** · 0054 · Magangué Occidente',
      'Juan Pérez · martes 1 de diciembre · 8:12 a. m. – 10:47 a. m. (2 h 35 min)',
      'Sin reporte.',
    ])
  })

  it('an auto-closed visit says it closed by itself, and one closed by the next says the time is inferred', () => {
    const automatic = formatVisitMessage(message({ closeReason: VisitCloseReason.AUTOMATIC, closedAt: '2026-12-02T01:12:00.000Z' }))
    // Its length is not told: nobody said when it ended.
    expect(automatic).toContain('8:12 a. m. – 8:12 p. m. (se cerró sola)')
    expect(automatic).not.toContain('min)')

    const next = formatVisitMessage(message({ closeReason: VisitCloseReason.NEXT_VISIT }))
    expect(next).toContain('8:12 a. m. – 10:47 a. m. (hora inferida)')
  })

  it('a visit that ended on another day names that day', () => {
    const text = formatVisitMessage(message({ closedAt: '2026-12-02T14:00:00.000Z' }))
    expect(text).toContain('8:12 a. m. – 2 de diciembre 9:00 a. m. (24 h 48 min)')
  })

  it('without a review it says what was said, as said: transcripts first, then what was typed', () => {
    const text = formatVisitMessage(
      message({ extraction: null, transcripts: ['Cambié el fusible.', 'Faltan tres tornillos.'], typedText: 'Quedó pendiente el string 7', voiceNotes: 2 }),
    )

    expect(text.split('\n').slice(2)).toEqual([
      '🎙️ Cambié el fusible.',
      '🎙️ Faltan tres tornillos.',
      '📝 Quedó pendiente el string 7',
    ])
  })

  it('voice notes nothing could read say solo audio, and photos alone say nothing of the report', () => {
    expect(formatVisitMessage(message({ extraction: null, voiceNotes: 1 })).split('\n').slice(2)).toEqual(['(solo audio)'])
    expect(formatVisitMessage(message({ extraction: null, voiceNotes: 0 })).split('\n')).toHaveLength(2)
    // A review that found nothing in it is the same as none.
    expect(formatVisitMessage(message({ extraction: NOTHING, transcripts: ['Todo bien.'], voiceNotes: 1 })).split('\n').slice(2)).toEqual(['🎙️ Todo bien.'])
  })

  it('typed text cannot mention anyone', () => {
    const text = formatVisitMessage(
      message({
        extraction: {
          ...NOTHING,
          motive: { kind: VisitMotive.OTHER, text: 'avisar a @everyone y <@123456789012345678>' },
          work: [{ description: '@here **resuelto**\n# título', state: WorkState.DONE }],
          notes: '<@&987654321> [click](http://malo.example)',
        },
        technicianName: '@everyone Juan',
        transcripts: [],
      }),
    )
    const raw = formatVisitMessage(message({ extraction: null, typedText: '@everyone <@1> `código`', transcripts: ['@here hola'], voiceNotes: 1 }))

    for (const out of [text, raw]) {
      // What Discord would read as a mention is not there: the @ is parted from the word, the < is escaped.
      expect(out).not.toMatch(/@everyone|@here|(?<!\\)<@/)
      expect(out).toContain('@​')
    }
    expect(text).not.toContain('\n# ')
    expect(text).toContain('\\*\\*resuelto\\*\\*')
    expect(text).toContain('\\[click\\]\\(http://malo.example\\)')
  })

  it('the longest list gives way when it does not fit', () => {
    const work = Array.from({ length: 30 }, (_, index) => ({
      description: `Trabajo número ${index + 1} con un texto bastante largo para ocupar espacio en el mensaje de la visita`,
      state: WorkState.DONE,
    }))
    const text = formatVisitMessage(message({ extraction: { ...FULL, work } }))

    expect(text.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    // The long list is the one cut, and it says where the rest is; the short ones are whole.
    expect(text).toContain('• … (completo en Klima Onsite)')
    expect(text).toContain('• ✅ Trabajo número 1 con')
    expect(text).not.toContain('Trabajo número 30 con')
    expect(text).toContain('• ↘️ Retiró: 2 × módulo de 550 W → bodega Sincelejo')
    expect(text).toContain('**Quién más estaba:** 1 persona: vigilante de Seguridad Atlas')
    expect(text).toContain('• ⚠️ Faltante: 12 metros de cable de 6 mm (bandeja norte)')
  })

  it('whatever does not fit, even a transcript of thousands of characters, ends within the limit and tells where the rest is', () => {
    const long = 'palabra '.repeat(1500)
    const text = formatVisitMessage(message({ extraction: null, transcripts: [long, long], voiceNotes: 2 }))

    expect(text.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    expect(text.endsWith('… (completo en Klima Onsite)')).toBe(true)
    // The cut never leaves half of an emoji.
    const emoji = formatVisitMessage(message({ extraction: null, typedText: '🙂'.repeat(1500) }))
    expect(emoji.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it('a visit whose files are still to come ends saying so, and that line is never cut', () => {
    expect(formatVisitMessage(message({ filesPending: true })).endsWith('\n(archivos pendientes)')).toBe(true)
    expect(formatVisitMessage(message())).not.toContain('archivos pendientes')

    const long = 'palabra '.repeat(1500)
    const text = formatVisitMessage(message({ extraction: null, transcripts: [long], voiceNotes: 1, filesPending: true }))
    expect(text.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT)
    expect(text.endsWith('… (completo en Klima Onsite)\n(archivos pendientes)')).toBe(true)
  })

  it('the quantity, the serial and the destination appear only when they were said', () => {
    const text = formatVisitMessage(
      message({
        extraction: {
          ...NOTHING,
          equipment: [
            { move: EquipmentMove.MOVED, description: 'inversor', quantity: null, serial: 'SN-7', destination: null },
            { move: EquipmentMove.REMOVED, description: 'cable', quantity: null, serial: null, destination: null },
          ],
        },
      }),
    )

    expect(text).toContain('• ↔️ Trasladó: inversor (serie SN-7)')
    expect(text).toContain('• ↘️ Retiró: cable')
    expect(text).not.toContain('×')
    expect(text).not.toContain('→')
  })

  it('others on the farm are said by role and company, never by name', () => {
    const text = formatVisitMessage(
      message({
        extraction: {
          ...NOTHING,
          people: [
            { name: 'Pedro Gómez', company: 'Acme', role: 'electricista' },
            { name: 'Ana Ruiz', company: null, role: 'vigilante' },
            { name: null, company: 'Electrosur', role: null },
            { name: 'Luis Mora', company: null, role: null },
          ],
        },
      }),
    )

    expect(text).toContain('**Quién más estaba:** 4 personas: electricista de Acme; vigilante; personal de Electrosur; una persona')
    expect(text).not.toMatch(/Pedro|Gómez|Ana|Ruiz|Luis|Mora/)
  })
})

describe('formatVisitFilesCaption', () => {
  it('names the visit, the time it opened and the technician, like the design', () => {
    expect(formatVisitFilesCaption('2026-12-01T13:12:00.000Z', 'Juan Pérez')).toBe('📎 Visita · 8:12 a. m. · Juan Pérez')
    expect(formatVisitFilesCaption('2026-12-01T13:12:00.000Z', '@everyone')).not.toContain('@everyone')
  })
})
