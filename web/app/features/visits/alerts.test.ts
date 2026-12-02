import type { AlertDetail, LedgerCheck, RaisedAlert } from './alerts'
import { describe, expect, it } from 'vitest'
import { FixKind } from '~/features/visits/types'
import {
  ALERT_RULE_LABELS,
  ALERT_SEVERITY_LABELS,
  alertDetailOf,
  AlertRule,
  AlertSeverity,
  ClockReason,
  formatAlertMessage,
  formatDaySummary,
  formatLedgerHead,
} from './alerts'

const APP = 'Klima Onsite'

/** Monday 30 November 2026, 8:12 a. m. in Bogotá. */
const OPENED = '2026-11-30T13:12:00.000Z'

function detail(rule: AlertRule, facts: Record<string, unknown>): AlertDetail {
  const read = alertDetailOf(rule, facts)
  if (read === null) throw new Error(`facts of ${rule} did not read: ${JSON.stringify(facts)}`)
  return read
}

function alert(changes: Partial<RaisedAlert> = {}): RaisedAlert {
  return {
    alertId: '6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f',
    rule: AlertRule.OFF_FARM,
    severity: AlertSeverity.HIGH,
    personName: 'Juan Pérez',
    reporterName: null,
    farmLabel: '0054 · Magangué Occidente',
    openedAt: OPENED,
    detail: detail(AlertRule.OFF_FARM, {
      away: 3,
      near: 0,
      otherFarm: 0,
      kinds: [FixKind.OPENING, FixKind.DURING, FixKind.CLOSING],
      pointMayBeWrong: false,
      pointUnconfirmed: false,
      staleCatalog: false,
    }),
    ...changes,
  }
}

/** One sample of the facts of every rule, as the database writes them. */
const SAMPLES: Record<AlertRule, Record<string, unknown>> = {
  [AlertRule.NO_REPORT]: { count: 2 },
  [AlertRule.NOT_CLOSED]: { count: 0 },
  [AlertRule.OFF_FARM]: {
    away: 1,
    near: 2,
    otherFarm: 1,
    kinds: ['durante'],
    pointMayBeWrong: true,
    pointUnconfirmed: true,
    staleCatalog: true,
  },
  [AlertRule.OTHER_FARM]: { otherFarmCode: '0055', sameTerrain: true, otherFarm: 2 },
  [AlertRule.NO_LOCATION]: {
    noPermission: 2,
    gpsOff: 1,
    noReading: 0,
    imprecise: 1,
    mocked: 1,
    farmWithoutPoint: 2,
  },
  [AlertRule.FARM_WITHOUT_POINT]: { readings: 3 },
  [AlertRule.MOCKED]: { count: 2 },
  [AlertRule.CLOCK]: { reason: 'desfase', skewMinutes: 18 },
  [AlertRule.OFF_HOURS]: {
    nightMinutes: 40,
    openedAtNight: true,
    urgentMotive: null,
    inferredEnd: true,
    endUnproven: true,
    boundNightMinutes: 300,
  },
  [AlertRule.LATE]: { hours: 31 },
  [AlertRule.LONG]: { hours: 9 },
  [AlertRule.MATERIAL_REMOVED]: { count: 2 },
  [AlertRule.THEFT]: {},
  [AlertRule.OUT_OF_ZONE]: {},
  [AlertRule.POINT_CHANGED]: { setByName: 'Darío Admin', radiusM: 400, reason: 'Estaba en la vía' },
  [AlertRule.DOUBTFUL_POINT]: { visits: 3, technicians: 2 },
}

describe('the rules', () => {
  it('are the database labels, in its order', () => {
    expect(Object.values(AlertRule)).toEqual([
      'sin_reporte',
      'sin_cerrar',
      'fuera_de_la_granja',
      'en_otra_granja',
      'sin_ubicacion',
      'granja_sin_punto',
      'ubicacion_simulada',
      'reloj_corrido',
      'fuera_de_horario',
      'enviada_tarde',
      'visita_larga',
      'material_retirado',
      'robo_reportado',
      'fuera_de_su_zona',
      'punto_cambiado',
      'punto_dudoso',
    ])
    expect(Object.values(AlertSeverity)).toEqual(['alta', 'media', 'baja'])
  })

  it('carry the labels of A.3, word for word', () => {
    expect(ALERT_RULE_LABELS).toEqual({
      [AlertRule.NO_REPORT]: 'Visita sin reporte',
      [AlertRule.NOT_CLOSED]: 'Visita sin cerrar (se cerró sola)',
      [AlertRule.OFF_FARM]: 'Ninguna lectura en la granja',
      [AlertRule.OTHER_FARM]: 'En otra granja',
      [AlertRule.NO_LOCATION]: 'Sin ubicación',
      [AlertRule.FARM_WITHOUT_POINT]: 'Granja sin punto',
      [AlertRule.MOCKED]: 'Ubicación simulada',
      [AlertRule.CLOCK]: 'Reloj del teléfono corrido',
      [AlertRule.OFF_HOURS]: 'Fuera de horario',
      [AlertRule.LATE]: 'Llegó tarde al servidor',
      [AlertRule.LONG]: 'Visita muy larga',
      [AlertRule.MATERIAL_REMOVED]: 'Material retirado',
      [AlertRule.THEFT]: 'Robo o faltante reportado',
      [AlertRule.OUT_OF_ZONE]: 'Fuera de su zona',
      [AlertRule.POINT_CHANGED]: 'Punto de granja cambiado',
      [AlertRule.DOUBTFUL_POINT]: '¿Punto de la granja equivocado?',
    })
    expect(ALERT_SEVERITY_LABELS).toEqual({ alta: 'Alta', media: 'Media', baja: 'Baja' })
  })

  it("reads every rule's facts narrowly, and nothing a rule does not write", () => {
    for (const rule of Object.values(AlertRule)) {
      expect(alertDetailOf(rule, SAMPLES[rule]), rule).not.toBeNull()
    }
    const read = alertDetailOf(AlertRule.OFF_FARM, {
      ...SAMPLES[AlertRule.OFF_FARM],
      distanceM: 3400,
      accuracyM: 12,
    })
    expect(JSON.stringify(read)).not.toMatch(/distance|accuracy|3400/)
    expect(alertDetailOf(AlertRule.CLOCK, { reason: 'otra', skewMinutes: 3 })).toBeNull()
    expect(alertDetailOf(AlertRule.LATE, 'no es un objeto')).toBeNull()
  })
})

describe('formatAlertMessage', () => {
  it('says the example of A.3', () => {
    expect(formatAlertMessage(alert(), APP)).toBe(
      [
        '🚨 **Alerta O&M · alta** — Ninguna lectura en la granja',
        'Juan Pérez · 0054 · Magangué Occidente · visita del lunes 30 de noviembre, 8:12 a. m.',
        '3 lecturas fuera de toda granja (apertura, durante y cierre); ninguna en la granja.',
        'Revísala en Klima Onsite → Integridad.',
      ].join('\n'),
    )
  })

  it('a far alert on a doubtful point says the point may be wrong', () => {
    const message = formatAlertMessage(
      alert({
        severity: AlertSeverity.MEDIUM,
        detail: detail(AlertRule.OFF_FARM, {
          ...SAMPLES[AlertRule.OFF_FARM],
          away: 3,
          near: 0,
          otherFarm: 0,
          pointUnconfirmed: false,
          staleCatalog: false,
        }),
      }),
      APP,
    )
    expect(message).toContain('⚠️ **Alerta O&M · media** — Ninguna lectura en la granja')
    expect(message).toContain('Ojo: el punto de esta granja puede estar mal.')
  })

  it('says why a place alert is not higher: near readings, another farm, a point nobody confirmed, an old catalog', () => {
    const message = formatAlertMessage(
      alert({
        severity: AlertSeverity.LOW,
        detail: detail(AlertRule.OFF_FARM, SAMPLES[AlertRule.OFF_FARM]),
      }),
      APP,
    )
    expect(message).toContain('1 lectura fuera de toda granja (durante); ninguna en la granja.')
    expect(message).toContain('Otras 2 cerca de la granja y 1 en otra granja.')
    expect(message).toContain('Ninguna visita ha confirmado el punto de esta granja.')
    expect(message).toContain('El teléfono pudo juzgar con un catálogo de granjas viejo.')
  })

  it('messages carry no coordinates, no distance and no accuracy, for any rule', () => {
    for (const rule of Object.values(AlertRule)) {
      const message = formatAlertMessage(alert({ rule, detail: detail(rule, SAMPLES[rule]) }), APP)
      expect(message, rule).not.toMatch(/latitud|longitud|precisi|\bkm\b|\d\s?m\b|metros|📍|radio/i)
    }
  })

  it('a theft reported is about the farm: who reported it goes last, as the reporter', () => {
    const message = formatAlertMessage(
      alert({
        rule: AlertRule.THEFT,
        personName: null,
        reporterName: 'Juan Pérez',
        detail: detail(AlertRule.THEFT, {}),
      }),
      APP,
    )
    expect(message.split('\n')[1]).toBe(
      '0054 · Magangué Occidente · visita del lunes 30 de noviembre, 8:12 a. m. · reporta Juan Pérez',
    )
    expect(message).toContain('El reporte habla de un robo o de un faltante.')
  })

  it('an alert about a farm or a point names no one but who changed it', () => {
    const doubtful = formatAlertMessage(
      alert({
        rule: AlertRule.DOUBTFUL_POINT,
        severity: AlertSeverity.MEDIUM,
        personName: null,
        openedAt: null,
        detail: detail(AlertRule.DOUBTFUL_POINT, SAMPLES[AlertRule.DOUBTFUL_POINT]),
      }),
      APP,
    )
    expect(doubtful.split('\n')[1]).toBe('0054 · Magangué Occidente')
    expect(doubtful).toContain(
      '3 visitas de 2 técnicos en 30 días sin ninguna lectura en la granja.',
    )
    expect(doubtful).not.toContain('Juan')

    const changed = formatAlertMessage(
      alert({
        rule: AlertRule.POINT_CHANGED,
        severity: AlertSeverity.MEDIUM,
        personName: null,
        openedAt: null,
        detail: detail(AlertRule.POINT_CHANGED, {
          setByName: 'Darío @everyone',
          radiusM: 400,
          reason: 'Estaba en la vía *de verdad*',
        }),
      }),
      APP,
    )
    expect(changed).toContain(
      'Darío @​everyone cambió el punto de la granja: «Estaba en la vía \\*de verdad\\*».',
    )
  })

  it('says each rule in its own words', () => {
    const say = (rule: AlertRule, facts: Record<string, unknown>) =>
      formatAlertMessage(alert({ rule, detail: detail(rule, facts) }), APP).split('\n')[2]

    expect(say(AlertRule.NO_REPORT, { count: 2 })).toBe(
      'Cerró la visita sin audio, foto ni texto. Es la 3.ª en 14 días.',
    )
    expect(say(AlertRule.NO_REPORT, { count: 0 })).toBe('Cerró la visita sin audio, foto ni texto.')
    expect(say(AlertRule.NOT_CLOSED, { count: 0 })).toBe('La visita se cerró sola a las 12 horas.')
    expect(
      say(AlertRule.OTHER_FARM, { otherFarmCode: '0055', sameTerrain: true, otherFarm: 2 }),
    ).toBe('2 lecturas en otra granja: 0055. Es del mismo terreno.')
    expect(
      say(AlertRule.OTHER_FARM, { otherFarmCode: null, sameTerrain: false, otherFarm: 1 }),
    ).toBe('1 lectura en una granja que el servidor no reconoce.')
    expect(say(AlertRule.NO_LOCATION, SAMPLES[AlertRule.NO_LOCATION])).toBe(
      'Ninguna lectura usable: 2 sin permiso, 1 con el GPS apagado, 1 muy imprecisa, 1 simulada. El teléfono dijo que la granja no tenía punto, y lo tenía.',
    )
    expect(
      say(AlertRule.NO_LOCATION, {
        noPermission: 0,
        gpsOff: 0,
        noReading: 0,
        imprecise: 0,
        mocked: 0,
        farmWithoutPoint: 0,
      }),
    ).toBe('No llegó ninguna lectura de esta visita.')
    expect(say(AlertRule.FARM_WITHOUT_POINT, { readings: 3 })).toBe(
      'La granja no tiene punto: sus lecturas no se pudieron juzgar.',
    )
    expect(say(AlertRule.MOCKED, { count: 2 })).toBe('2 lecturas con ubicación simulada.')
    expect(say(AlertRule.CLOCK, { reason: ClockReason.SKEW, skewMinutes: 18 })).toBe(
      'La hora del teléfono estaba 18 min corrida.',
    )
    expect(say(AlertRule.CLOCK, { reason: ClockReason.JUMP, skewMinutes: 15 })).toBe(
      'La hora del teléfono se cambió a mano durante la visita.',
    )
    expect(say(AlertRule.CLOCK, { reason: ClockReason.MANUAL, skewMinutes: 0 })).toBe(
      'El teléfono tiene la hora puesta a mano.',
    )
    expect(
      say(AlertRule.OFF_HOURS, {
        nightMinutes: 40,
        openedAtNight: true,
        urgentMotive: false,
        inferredEnd: false,
        endUnproven: false,
        boundNightMinutes: 40,
      }),
    ).toBe('Abrió de noche (entre las 8 p. m. y las 5 a. m.).')
    expect(
      say(AlertRule.OFF_HOURS, {
        nightMinutes: 45,
        openedAtNight: false,
        urgentMotive: true,
        inferredEnd: true,
        endUnproven: true,
        boundNightMinutes: 300,
      }),
    ).toBe(
      '45 min de la visita cayeron de noche (entre las 8 p. m. y las 5 a. m.). El reporte da un motivo urgente (emergencia o correctivo). La hora de salida es inferida de su última lectura.',
    )
    expect(
      say(AlertRule.OFF_HOURS, {
        nightMinutes: 95,
        openedAtNight: false,
        urgentMotive: false,
        inferredEnd: false,
        endUnproven: true,
        boundNightMinutes: 95,
      }),
    ).toBe(
      '95 min de la visita cayeron de noche (entre las 8 p. m. y las 5 a. m.). La lectura del cierre no fue en la granja.',
    )
    expect(
      say(AlertRule.OFF_HOURS, {
        nightMinutes: 0,
        openedAtNight: true,
        urgentMotive: null,
        inferredEnd: false,
        endUnproven: false,
        boundNightMinutes: 0,
      }),
    ).toBe(
      'Abrió de noche (entre las 8 p. m. y las 5 a. m.). Aún no se sabe si fue una emergencia.',
    )
    expect(
      say(AlertRule.OFF_HOURS, {
        nightMinutes: 0,
        openedAtNight: false,
        urgentMotive: false,
        inferredEnd: false,
        endUnproven: false,
        boundNightMinutes: 0,
      }),
    ).toBe('Fuera de la jornada (lunes a sábado, de 6 a. m. a 6 p. m.).')
    expect(say(AlertRule.LATE, { hours: 31 })).toBe('Llegó al servidor 31 h después de abrirse.')
    expect(say(AlertRule.LONG, { hours: 9 })).toBe('Duró más de 9 h.')
    expect(say(AlertRule.MATERIAL_REMOVED, { count: 1 })).toBe(
      'El reporte dice que retiró 1 equipo o material.',
    )
    expect(say(AlertRule.OUT_OF_ZONE, {})).toBe('La granja no es de sus zonas.')
  })

  it('an alert of no farm says whom it is about and nothing of a farm', () => {
    const message = formatAlertMessage(
      alert({ farmLabel: null, openedAt: null, rule: AlertRule.CLOCK, detail: null }),
      APP,
    )
    expect(message.split('\n')[1]).toBe('Juan Pérez')
  })

  it('facts that cannot be read leave the message without them, and it still goes', () => {
    expect(formatAlertMessage(alert({ detail: null }), APP)).toBe(
      [
        '🚨 **Alerta O&M · alta** — Ninguna lectura en la granja',
        'Juan Pérez · 0054 · Magangué Occidente · visita del lunes 30 de noviembre, 8:12 a. m.',
        'Revísala en Klima Onsite → Integridad.',
      ].join('\n'),
    )
  })

  it('typed names cannot mention anyone or fake formatting', () => {
    const message = formatAlertMessage(
      alert({ personName: '@here **Juan**', farmLabel: '0054 · [granja](http://x)' }),
      APP,
    )
    expect(message).toContain('@​here \\*\\*Juan\\*\\* · 0054 · \\[granja\\]\\(http://x\\)')
  })
})

describe('formatDaySummary', () => {
  it('the daily summary counts the day and lists the low ones', () => {
    expect(
      formatDaySummary(
        '2026-11-30',
        { visits: 14, high: 2, medium: 3, low: 4 },
        {
          [AlertRule.OUT_OF_ZONE]: 1,
          [AlertRule.LATE]: 3,
        },
      ),
    ).toBe(
      [
        '🧾 **O&M · lunes 30 de noviembre:** 14 visitas · alertas: 2 altas, 3 medias, 4 bajas.',
        'Bajas: 3 × Llegó tarde al servidor, 1 × Fuera de su zona.',
        'Revísalas en Integridad.',
      ].join('\n'),
    )
  })

  it('a quiet day says so, in the singular where it is one', () => {
    expect(formatDaySummary('2026-11-30', { visits: 1, high: 0, medium: 1, low: 0 }, {})).toBe(
      [
        '🧾 **O&M · lunes 30 de noviembre:** 1 visita · alertas: 0 altas, 1 media, 0 bajas.',
        'Revísalas en Integridad.',
      ].join('\n'),
    )
  })
})

describe('formatLedgerHead', () => {
  const HASH = '9f2c'.padEnd(64, '0')
  const whole: LedgerCheck = {
    ok: true,
    brokenAt: null,
    unlinked: null,
    lastSeq: 1284,
    lastHash: HASH,
    complete: true,
  }

  it('posts the head whole: its number and its full hash', () => {
    expect(formatLedgerHead('2026-11-30', whole, 1200)).toBe(
      [
        '🔗 **Registro O&M · lunes 30 de noviembre:** íntegro hasta el #1.284 (revisado desde el #1.200).',
        `\`${HASH}\``,
      ].join('\n'),
    )
  })

  it('says when the check was capped and goes on tomorrow', () => {
    expect(formatLedgerHead('2026-11-30', { ...whole, complete: false }, null)).toBe(
      [
        '🔗 **Registro O&M · lunes 30 de noviembre:** íntegro hasta el #1.284 (revisado desde el principio). Faltan eslabones por revisar: sigue mañana.',
        `\`${HASH}\``,
      ].join('\n'),
    )
  })

  it('a broken record says where, and to tell legal', () => {
    expect(
      formatLedgerHead('2026-11-30', { ...whole, ok: false, brokenAt: 812, lastSeq: 811 }, 700),
    ).toBe(
      '⛔ **Registro O&M · lunes 30 de noviembre:** el registro no cuadra desde el #812. Avisa a jurídica.',
    )
    expect(
      formatLedgerHead(
        '2026-11-30',
        { ...whole, ok: false, brokenAt: 700, lastSeq: null, lastHash: null },
        700,
      ),
    ).toBe(
      '⛔ **Registro O&M · lunes 30 de noviembre:** el eslabón #700 que se publicó ya no está como se publicó: el registro se reescribió. Avisa a jurídica.',
    )
    expect(
      formatLedgerHead('2026-11-30', { ...whole, ok: false, unlinked: 'om_alerts:12/11' }, 700),
    ).toBe(
      '⛔ **Registro O&M · lunes 30 de noviembre:** hay filas sin eslabón o eslabones sin fila (om\\_alerts: 12 filas, 11 eslabones). Avisa a jurídica.',
    )
  })

  it('an empty record says so', () => {
    expect(formatLedgerHead('2026-11-30', { ...whole, lastSeq: null, lastHash: null }, null)).toBe(
      '🔗 **Registro O&M · lunes 30 de noviembre:** el registro está vacío.',
    )
  })
})
