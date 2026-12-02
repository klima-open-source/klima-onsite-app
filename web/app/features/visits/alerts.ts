/**
 * The alerts of O&M visits as the auditors read them in their private channel (A.3 of
 * `docs/klima-onsite/2026-12-02-oym-enmiendas.md`): a question for at most three people, never an accusation
 * and never a proof. The rules themselves live only in the database (`20261202040000_oym_alerts.sql`), with
 * their constants named there; this module names them, says them in Spanish and reads the facts each one
 * carries — counts, minutes, flags, a farm's code: never a coordinate, a distance or an accuracy (none exists).
 *
 * Nothing here ever reaches a technician or a farm's thread: the only messages are for the private channel.
 * Pure on purpose (no Discord, no database, no clock). Every name and every text a person wrote goes through
 * the residents' `plain`, so it cannot fake formatting or show as a mention.
 */
import { z } from 'zod'
import { APP_LOCALE, APP_TIME_ZONE, APP_UTC_OFFSET } from '~/config/app'
import { plain } from '~/features/reports/discord-message'
import { FixKind } from '~/features/visits/types'
import { dayAndMonth, timeOfDay, weekdayName } from '~/utils/date'

/** The rules, as the database's `om_alert_rule` names them, in its order. */
export enum AlertRule {
  NO_REPORT = 'sin_reporte',
  NOT_CLOSED = 'sin_cerrar',
  OFF_FARM = 'fuera_de_la_granja',
  OTHER_FARM = 'en_otra_granja',
  NO_LOCATION = 'sin_ubicacion',
  FARM_WITHOUT_POINT = 'granja_sin_punto',
  MOCKED = 'ubicacion_simulada',
  CLOCK = 'reloj_corrido',
  OFF_HOURS = 'fuera_de_horario',
  LATE = 'enviada_tarde',
  LONG = 'visita_larga',
  MATERIAL_REMOVED = 'material_retirado',
  THEFT = 'robo_reportado',
  OUT_OF_ZONE = 'fuera_de_su_zona',
  POINT_CHANGED = 'punto_cambiado',
  DOUBTFUL_POINT = 'punto_dudoso',
}

/** The database's `om_alert_severity`. `alta` and `media` go to the channel at once; `baja`, in the day's summary. */
export enum AlertSeverity {
  HIGH = 'alta',
  MEDIUM = 'media',
  LOW = 'baja',
}

/** Why a phone's clock is in question (`reloj_corrido`). */
export enum ClockReason {
  SKEW = 'desfase',
  JUMP = 'salto',
  MANUAL = 'hora_manual',
}

/** A.3, word for word. */
export const ALERT_RULE_LABELS: Record<AlertRule, string> = {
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
}

export const ALERT_SEVERITY_LABELS: Record<AlertSeverity, string> = {
  [AlertSeverity.HIGH]: 'Alta',
  [AlertSeverity.MEDIUM]: 'Media',
  [AlertSeverity.LOW]: 'Baja',
}

const SEVERITY_MARKS: Record<AlertSeverity, string> = {
  [AlertSeverity.HIGH]: '🚨',
  [AlertSeverity.MEDIUM]: '⚠️',
  [AlertSeverity.LOW]: '🔹',
}

const Count = z.number().int().nonnegative()

/**
 * What each rule writes in `detail`, narrowly: the facts that made it fire. `z.object` drops any other key, so a
 * distance or a position that ever got there would not be read, let alone said.
 */
const DETAIL_SCHEMAS = {
  [AlertRule.NO_REPORT]: z.object({ count: Count }),
  [AlertRule.NOT_CLOSED]: z.object({ count: Count }),
  [AlertRule.OFF_FARM]: z.object({
    away: Count,
    near: Count,
    otherFarm: Count,
    kinds: z.array(z.enum(FixKind)),
    pointMayBeWrong: z.boolean(),
    pointUnconfirmed: z.boolean(),
    staleCatalog: z.boolean(),
  }),
  [AlertRule.OTHER_FARM]: z.object({
    otherFarmCode: z.string().nullable(),
    sameTerrain: z.boolean(),
    otherFarm: Count,
  }),
  [AlertRule.NO_LOCATION]: z.object({
    noPermission: Count,
    gpsOff: Count,
    noReading: Count,
    imprecise: Count,
    mocked: Count,
    farmWithoutPoint: Count,
  }),
  [AlertRule.FARM_WITHOUT_POINT]: z.object({ readings: Count }),
  [AlertRule.MOCKED]: z.object({ count: Count }),
  [AlertRule.CLOCK]: z.object({ reason: z.enum(ClockReason), skewMinutes: Count }),
  [AlertRule.OFF_HOURS]: z.object({
    nightMinutes: Count,
    openedAtNight: z.boolean(),
    /** Whether the report gives an urgent motive (an emergency or a corrective call-out); null while unread. */
    urgentMotive: z.boolean().nullable(),
    /** The closing was a bound (his next visit, or by itself): the end is his last reading. */
    inferredEnd: z.boolean(),
    /** The end is not proven on the farm (inferred, or his closing reading was not there): never above `media`. */
    endUnproven: z.boolean(),
    /** The night minutes up to the closing as recorded: for the auditor, never in the severity. */
    boundNightMinutes: Count,
  }),
  [AlertRule.LATE]: z.object({ hours: Count }),
  [AlertRule.LONG]: z.object({ hours: Count }),
  [AlertRule.MATERIAL_REMOVED]: z.object({ count: Count }),
  [AlertRule.THEFT]: z.object({}),
  [AlertRule.OUT_OF_ZONE]: z.object({}),
  [AlertRule.POINT_CHANGED]: z.object({
    setByName: z.string(),
    radiusM: Count,
    reason: z.string(),
  }),
  [AlertRule.DOUBTFUL_POINT]: z.object({ visits: Count, technicians: Count }),
} satisfies Record<AlertRule, z.ZodType>

/** The facts of an alert, read for its rule. */
export type AlertDetail = {
  [R in AlertRule]: { rule: R; facts: z.infer<(typeof DETAIL_SCHEMAS)[R]> }
}[AlertRule]

/** The facts an alert carries, read narrowly for its rule; null when they are not what that rule writes. */
export function alertDetailOf(rule: AlertRule, raw: unknown): AlertDetail | null {
  const parsed = DETAIL_SCHEMAS[rule].safeParse(raw)
  // The schema was chosen by `rule`, so the facts are that rule's: TypeScript cannot follow the index.
  return parsed.success ? ({ rule, facts: parsed.data } as AlertDetail) : null
}

/** An alert as the private channel is told of it. */
export interface RaisedAlert {
  alertId: string
  rule: AlertRule
  severity: AlertSeverity
  /** Whom the alert is about (any role); null for a fact of the farm (a theft reported, a farm's point). */
  personName: string | null
  /** Who told of it (a theft reported in his visit): never its subject. */
  reporterName: string | null
  /** `0054 · Magangué Occidente`; null for an alert of no farm. */
  farmLabel: string | null
  /** The visit's opening (its corrected time); null for an alert about a farm or a point. */
  openedAt: string | null
  /** The facts; null when they could not be read (the message still goes, without them). */
  detail: AlertDetail | null
}

/** The day's numbers (`om_day_summary`): visits opened, and alerts raised by their highest severity. */
export interface OmDayCounts {
  visits: number
  high: number
  medium: number
  low: number
}

/** A link of the record: what the robot publishes every day, and where the next day's check starts. */
export interface LedgerHead {
  seq: number
  hash: string
}

/** What the check of the record found (`verify_om_ledger_since`). */
export interface LedgerCheck {
  ok: boolean
  /** The first link that does not hold (or the published head that no longer does). */
  brokenAt: number | null
  /** `table:rows/links` when a chained table and the record disagree. */
  unlinked: string | null
  /** The last link found whole: what is published. Null when the record is empty or the head did not hold. */
  lastSeq: number | null
  lastHash: string | null
  /** Whether the check reached the head (a check is capped per run). */
  complete: boolean
}

const NUMBER = new Intl.NumberFormat(APP_LOCALE)

/** «3 lecturas», «1 lectura». */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** «apertura, durante y cierre». */
function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} y ${items.at(-1) ?? ''}`
}

/** «lunes 30 de noviembre». */
function dayLabel(instant: string): string {
  return `${weekdayName(instant, APP_TIME_ZONE)} ${dayAndMonth(instant, APP_TIME_ZONE)}`
}

/** A Bogotá date (`YYYY-MM-DD`) as the instant of its noon, for the day's labels. */
function noonOf(day: string): string {
  return `${day}T12:00:00${APP_UTC_OFFSET}`
}

const NIGHT = '(entre las 8 p. m. y las 5 a. m.)'

/** What the facts say, one sentence after another, in the rule's own words. */
function factsOf(detail: AlertDetail): string[] {
  switch (detail.rule) {
    case AlertRule.NO_REPORT:
    case AlertRule.NOT_CLOSED: {
      const first =
        detail.rule === AlertRule.NO_REPORT
          ? 'Cerró la visita sin audio, foto ni texto.'
          : 'La visita se cerró sola a las 12 horas.'
      return detail.facts.count > 0
        ? [first, `Es la ${detail.facts.count + 1}.ª en 14 días.`]
        : [first]
    }
    case AlertRule.OFF_FARM: {
      const { facts } = detail
      const kinds = facts.kinds.length > 0 ? ` (${listed(facts.kinds)})` : ''
      const lines = [
        `${count(facts.away, 'lectura', 'lecturas')} fuera de toda granja${kinds}; ninguna en la granja.`,
      ]
      const others = [
        ...(facts.near > 0 ? [`${facts.near} cerca de la granja`] : []),
        ...(facts.otherFarm > 0 ? [`${facts.otherFarm} en otra granja`] : []),
      ]
      if (others.length > 0) lines.push(`Otras ${listed(others)}.`)
      if (facts.pointMayBeWrong) lines.push('Ojo: el punto de esta granja puede estar mal.')
      if (facts.pointUnconfirmed)
        lines.push('Ninguna visita ha confirmado el punto de esta granja.')
      if (facts.staleCatalog)
        lines.push('El teléfono pudo juzgar con un catálogo de granjas viejo.')
      return lines
    }
    case AlertRule.OTHER_FARM: {
      const { facts } = detail
      if (facts.otherFarmCode === null) {
        return [
          `${count(facts.otherFarm, 'lectura', 'lecturas')} en una granja que el servidor no reconoce.`,
        ]
      }
      const lines = [
        `${count(facts.otherFarm, 'lectura', 'lecturas')} en otra granja: ${plain(facts.otherFarmCode)}.`,
      ]
      if (facts.sameTerrain) lines.push('Es del mismo terreno.')
      return lines
    }
    case AlertRule.NO_LOCATION: {
      const { facts } = detail
      const kinds = [
        ...(facts.noPermission > 0 ? [`${facts.noPermission} sin permiso`] : []),
        ...(facts.gpsOff > 0 ? [`${facts.gpsOff} con el GPS apagado`] : []),
        ...(facts.noReading > 0 ? [`${facts.noReading} sin respuesta en 20 s`] : []),
        ...(facts.imprecise > 0
          ? [`${facts.imprecise} muy ${facts.imprecise === 1 ? 'imprecisa' : 'imprecisas'}`]
          : []),
        ...(facts.mocked > 0
          ? [`${facts.mocked} ${facts.mocked === 1 ? 'simulada' : 'simuladas'}`]
          : []),
      ]
      const lines = [
        kinds.length > 0
          ? `Ninguna lectura usable: ${kinds.join(', ')}.`
          : 'No llegó ninguna lectura de esta visita.',
      ]
      if (facts.farmWithoutPoint > 0)
        lines.push('El teléfono dijo que la granja no tenía punto, y lo tenía.')
      return lines
    }
    case AlertRule.FARM_WITHOUT_POINT:
      return ['La granja no tiene punto: sus lecturas no se pudieron juzgar.']
    case AlertRule.MOCKED:
      return [`${count(detail.facts.count, 'lectura', 'lecturas')} con ubicación simulada.`]
    case AlertRule.CLOCK: {
      const said: Record<ClockReason, string> = {
        [ClockReason.SKEW]: `La hora del teléfono estaba ${detail.facts.skewMinutes} min corrida.`,
        [ClockReason.JUMP]: 'La hora del teléfono se cambió a mano durante la visita.',
        [ClockReason.MANUAL]: 'El teléfono tiene la hora puesta a mano.',
      }
      return [said[detail.facts.reason]]
    }
    case AlertRule.OFF_HOURS: {
      const { facts } = detail
      const lines: string[] = []
      if (facts.openedAtNight) lines.push(`Abrió de noche ${NIGHT}.`)
      else if (facts.nightMinutes > 0)
        lines.push(`${facts.nightMinutes} min de la visita cayeron de noche ${NIGHT}.`)
      else lines.push('Fuera de la jornada (lunes a sábado, de 6 a. m. a 6 p. m.).')
      if (facts.urgentMotive === true)
        lines.push('El reporte da un motivo urgente (emergencia o correctivo).')
      if (facts.urgentMotive === null && (facts.openedAtNight || facts.nightMinutes > 0)) {
        lines.push('Aún no se sabe si fue una emergencia.')
      }
      if (facts.inferredEnd) lines.push('La hora de salida es inferida de su última lectura.')
      else if (facts.endUnproven && facts.nightMinutes > 0)
        lines.push('La lectura del cierre no fue en la granja.')
      return lines
    }
    case AlertRule.LATE:
      return [`Llegó al servidor ${detail.facts.hours} h después de abrirse.`]
    case AlertRule.LONG:
      return [`Duró más de ${detail.facts.hours} h.`]
    case AlertRule.MATERIAL_REMOVED:
      return [
        `El reporte dice que retiró ${count(detail.facts.count, 'equipo o material', 'equipos o materiales')}.`,
      ]
    case AlertRule.THEFT:
      return ['El reporte habla de un robo o de un faltante.']
    case AlertRule.OUT_OF_ZONE:
      return ['La granja no es de sus zonas.']
    case AlertRule.POINT_CHANGED:
      return [
        `${plain(detail.facts.setByName)} cambió el punto de la granja: «${plain(detail.facts.reason)}».`,
      ]
    case AlertRule.DOUBTFUL_POINT:
      return [
        `${count(detail.facts.visits, 'visita', 'visitas')} de ${count(detail.facts.technicians, 'técnico', 'técnicos')} en 30 días sin ninguna lectura en la granja.`,
        'Mientras tanto, sus alertas de lugar quedan en media como máximo.',
      ]
  }
}

/** Who and where: the person first when it is about someone; the farm first when it is a fact of the farm. */
function whoAndWhere(alert: RaisedAlert): string {
  const farm = alert.farmLabel === null ? [] : [plain(alert.farmLabel)]
  const visit =
    alert.openedAt === null
      ? []
      : [`visita del ${dayLabel(alert.openedAt)}, ${timeOfDay(alert.openedAt, APP_TIME_ZONE)}`]
  if (alert.personName !== null) return [plain(alert.personName), ...farm, ...visit].join(' · ')
  return [
    ...farm,
    ...visit,
    ...(alert.reporterName === null ? [] : [`reporta ${plain(alert.reporterName)}`]),
  ].join(' · ')
}

/** The alert's message for the private channel (A.3's example): no coordinate, no distance, no accuracy. */
export function formatAlertMessage(alert: RaisedAlert, appName: string): string {
  const facts = alert.detail === null ? [] : factsOf(alert.detail)
  return [
    `${SEVERITY_MARKS[alert.severity]} **Alerta O&M · ${ALERT_SEVERITY_LABELS[alert.severity].toLowerCase()}** — ${ALERT_RULE_LABELS[alert.rule]}`,
    whoAndWhere(alert),
    ...(facts.length > 0 ? [facts.join(' ')] : []),
    `Revísala en ${appName} → Integridad.`,
  ].join('\n')
}

/** The day's summary: what it had, and the low alerts by rule (the high and medium ones went out one by one). */
export function formatDaySummary(
  day: string,
  counts: OmDayCounts,
  lows: Partial<Record<AlertRule, number>>,
): string {
  const head =
    `🧾 **O&M · ${dayLabel(noonOf(day))}:** ${count(counts.visits, 'visita', 'visitas')} · alertas: ` +
    `${count(counts.high, 'alta', 'altas')}, ${count(counts.medium, 'media', 'medias')}, ${count(counts.low, 'baja', 'bajas')}.`
  const rows = Object.values(AlertRule)
    .map((rule) => ({ rule, n: lows[rule] ?? 0 }))
    .filter(({ n }) => n > 0)
    .sort(
      (a, b) =>
        b.n - a.n || ALERT_RULE_LABELS[a.rule].localeCompare(ALERT_RULE_LABELS[b.rule], APP_LOCALE),
    )
    .map(({ rule, n }) => `${n} × ${ALERT_RULE_LABELS[rule]}`)
  return [
    head,
    ...(rows.length > 0 ? [`Bajas: ${rows.join(', ')}.`] : []),
    'Revísalas en Integridad.',
  ].join('\n')
}

/**
 * The day's head of the record, for the private channel: the copy outside the database that shows a chain
 * rewritten whole. Its number and its FULL hash when the check held; where it failed, and to tell legal, when not.
 * `fromSeq`: the head the check started from (null: the first link).
 */
export function formatLedgerHead(day: string, check: LedgerCheck, fromSeq: number | null): string {
  const title = `**Registro O&M · ${dayLabel(noonOf(day))}:**`
  if (!check.ok) {
    let why: string
    if (check.unlinked !== null) {
      const [table = '', numbers = ''] = check.unlinked.split(':')
      const [rows = '?', links = '?'] = numbers.split('/')
      why = `hay filas sin eslabón o eslabones sin fila (${plain(table)}: ${rows} filas, ${links} eslabones)`
    } else if (check.lastSeq === null && check.brokenAt !== null && check.brokenAt === fromSeq) {
      why = `el eslabón #${NUMBER.format(check.brokenAt)} que se publicó ya no está como se publicó: el registro se reescribió`
    } else {
      why = `el registro no cuadra desde el #${NUMBER.format(check.brokenAt ?? 0)}`
    }
    return `⛔ ${title} ${why}. Avisa a jurídica.`
  }
  if (check.lastSeq === null || check.lastHash === null)
    return `🔗 ${title} el registro está vacío.`
  const from = fromSeq === null ? 'desde el principio' : `desde el #${NUMBER.format(fromSeq)}`
  const rest = check.complete ? '' : ' Faltan eslabones por revisar: sigue mañana.'
  return [
    `🔗 ${title} íntegro hasta el #${NUMBER.format(check.lastSeq)} (revisado ${from}).${rest}`,
    `\`${check.lastHash}\``,
  ].join('\n')
}
