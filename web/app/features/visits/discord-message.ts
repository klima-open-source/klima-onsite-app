/**
 * The message of a visit in its farm's Discord thread: who went, when, and what was done, found and
 * moved, in the order the technician is asked for it (diseño §9.4). One message per visit, written
 * when it is posted, after it closed; its files go in messages of their own below it.
 *
 * What goes to the farm's thread is the operational report and nothing else: no place, no distance,
 * no judgement about where anyone was, and nothing about how the visit was recorded (readings, the
 * phone's clock, alerts). The message has no field for any of it, so no input can put it there.
 *
 * Pure on purpose, like the day message of the residents: no Discord, no database, no clock, no
 * model. Everything a person said or typed goes through `plain` (the residents' own), so it cannot
 * fake formatting, hide a link or show as a mention.
 */
import type { VisitExtraction } from '~/features/visits/extraction'
import { APP_TIME_ZONE } from '~/config/app'
import { DISCORD_CONTENT_LIMIT, plain } from '~/features/reports/discord-message'
import { EquipmentMove, FindingKind, WorkState } from '~/features/visits/extraction'
import { EQUIPMENT_MOVE_LABELS, FINDING_KIND_LABELS, VISIT_MOTIVE_LABELS } from '~/features/visits/labels'
import { VisitCloseReason } from '~/features/visits/types'
import { dayAndMonth, timeOfDay, todayIn, weekdayName } from '~/utils/date'

/** What a list cut short ends with: the office has it whole. */
const COMPLETE_IN_KLIMA = '… (completo en Klima Onsite)'

/** The last line of a visit the robot posted as text only: its technician's own publish posts the files below. */
const FILES_PENDING = '(archivos pendientes)'

export interface VisitMessage {
  /** The farm as people call it: `0054 · Magangué Occidente`. */
  farmLabel: string
  technicianName: string
  /** The visit's own times, ISO instants (the database's corrected ones). */
  openedAt: string
  closedAt: string
  closeReason: VisitCloseReason
  /** What the last review that did not fail made of the report; null when none did or it holds nothing. */
  extraction: VisitExtraction | null
  /** What the voice notes say, for a visit no review has read. */
  transcripts: string[]
  /** What the technician typed. */
  typedText: string | null
  /** How many voice notes the visit carries. */
  voiceNotes: number
  /** Whether the visit has any file or any text at all. */
  hasAnything: boolean
  /** Whether its files are still to come below it: the robot posts the text of a visit nobody published, never files. */
  filesPending: boolean
}

const WORK_MARKS: Record<WorkState, string> = {
  [WorkState.DONE]: '✅',
  [WorkState.PENDING]: '🔜',
}

/** Theft and vandalism call for more than a damage does. */
const FINDING_MARKS: Record<FindingKind, string> = {
  [FindingKind.DAMAGE]: '⚠️',
  [FindingKind.MISSING]: '⚠️',
  [FindingKind.THEFT]: '🚨',
  [FindingKind.VANDALISM]: '🚨',
  [FindingKind.OTHER]: '⚠️',
}

const EQUIPMENT_MARKS: Record<EquipmentMove, string> = {
  [EquipmentMove.REMOVED]: '↘️',
  [EquipmentMove.INSTALLED]: '↗️',
  [EquipmentMove.MOVED]: '↔️',
}

/** «2 h 35 min», «45 min», «3 h». */
function duration(from: string, to: string): string {
  const minutes = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

/** What the closing says of itself: nobody said when a visit closed by itself or by the next one ended. */
function closing(message: VisitMessage): string {
  const sameDay = todayIn(APP_TIME_ZONE, new Date(message.openedAt)) === todayIn(APP_TIME_ZONE, new Date(message.closedAt))
  const time = timeOfDay(message.closedAt, APP_TIME_ZONE)
  const at = sameDay ? time : `${dayAndMonth(message.closedAt, APP_TIME_ZONE)} ${time}`
  const note: Record<VisitCloseReason, string> = {
    [VisitCloseReason.TECHNICIAN]: duration(message.openedAt, message.closedAt),
    [VisitCloseReason.NEXT_VISIT]: 'hora inferida',
    [VisitCloseReason.AUTOMATIC]: 'se cerró sola',
  }
  return `${at} (${note[message.closeReason]})`
}

/** The first letter in lower case, unless the text starts with an acronym («DC», «MPPT»). */
function lowerFirst(text: string): string {
  const [first = '', second = ''] = text
  if (second !== '' && second === second.toUpperCase() && second !== second.toLowerCase()) return text
  return first.toLowerCase() + text.slice(1)
}

/** A line cut short for the limit: what is shown, and how many rows were left out. */
interface Trimmable {
  rows: string[]
  /** How the rows read once some of them are left out. */
  render: (rows: string[], cut: boolean) => string[]
}

function listOf(title: string, rows: string[]): Trimmable {
  return {
    rows,
    render: (shown, cut) => [`**${title}**`, ...shown, ...(cut ? [`• ${COMPLETE_IN_KLIMA}`] : [])],
  }
}

/**
 * How somebody else on the farm is said: by role and company, never by name. The thread is read by
 * many, and a name here would put a third party in front of all of them; names stay in the stored
 * review for the office. `electricista de Acme`, `vigilante`, `personal de Acme`, `una persona`.
 */
function personLabel(person: VisitExtraction['people'][number]): string {
  const company = person.company === null ? null : plain(person.company)
  if (person.role !== null) return company === null ? plain(person.role) : `${plain(person.role)} de ${company}`
  return company === null ? 'una persona' : `personal de ${company}`
}

function hasContent(extraction: VisitExtraction | null): extraction is VisitExtraction {
  return (
    extraction !== null &&
    (extraction.motive !== null ||
      extraction.work.length > 0 ||
      extraction.findings.length > 0 ||
      extraction.equipment.length > 0 ||
      extraction.people.length > 0 ||
      extraction.notes !== null)
  )
}

function workRows(extraction: VisitExtraction): string[] {
  return extraction.work.map((row) => `• ${WORK_MARKS[row.state]} ${plain(row.description)}`)
}

function findingRows(extraction: VisitExtraction): string[] {
  return extraction.findings.map(
    (row) =>
      `• ${FINDING_MARKS[row.kind]} ${FINDING_KIND_LABELS[row.kind]}: ${plain(row.description)}${row.equipment ? ` (${plain(row.equipment)})` : ''}`,
  )
}

function equipmentRows(extraction: VisitExtraction): string[] {
  return extraction.equipment.map((row) => {
    const quantity = row.quantity === null ? '' : `${row.quantity} × `
    const serial = row.serial ? ` (serie ${plain(row.serial)})` : ''
    const destination = row.destination ? ` → ${plain(row.destination)}` : ''
    return `• ${EQUIPMENT_MARKS[row.move]} ${EQUIPMENT_MOVE_LABELS[row.move]}: ${quantity}${plain(row.description)}${serial}${destination}`
  })
}

/** What was said, as said: for a visit with nothing structured in it. */
function saidLines(message: VisitMessage): string[] {
  const lines = [
    ...message.transcripts.map((transcript) => `🎙️ ${plain(transcript)}`),
    ...(message.typedText ? [`📝 ${plain(message.typedText)}`] : []),
  ]
  if (lines.length > 0) return lines
  // Photos alone follow in their own message: there is nothing to say of them here.
  return message.voiceNotes > 0 ? ['(solo audio)'] : []
}

/** What the message says when it has nothing structured to say. */
function fallbackLines(message: VisitMessage): string[] {
  const said = saidLines(message)
  if (said.length > 0 || message.hasAnything) return said
  return ['Sin reporte.']
}

/** The text cut at `at` characters without leaving half of a character that takes two. */
function cutAt(text: string, at: number): string {
  const code = text.charCodeAt(at - 1)
  const splitsPair = code >= 0xd800 && code <= 0xdbff
  return text.slice(0, splitsPair ? at - 1 : at)
}

/** Where the rest is, when even the lines that cannot be left out do not fit. */
function cutShort(content: string, limit: number): string {
  if (content.length <= limit) return content
  return `${cutAt(content, limit - COMPLETE_IN_KLIMA.length - 1)}\n${COMPLETE_IN_KLIMA}`
}

/**
 * The message of the visit, within `limit`. When it does not fit, the longest list gives way first,
 * a row at a time from its end, each cut list ending with where the rest is; then the notes; and
 * only what cannot be left out (the header, the motive, a long transcript) is cut short. A visit
 * whose files are still to come ends with «(archivos pendientes)», which is never cut.
 */
export function formatVisitMessage(message: VisitMessage, limit = DISCORD_CONTENT_LIMIT): string {
  const pending = message.filesPending ? `\n${FILES_PENDING}` : ''
  return bodyOf(message, limit - pending.length) + pending
}

function bodyOf(message: VisitMessage, limit: number): string {
  const head = [
    `🛠️ **Visita de O&M** · ${plain(message.farmLabel)}`,
    `${plain(message.technicianName)} · ${weekdayName(message.openedAt, APP_TIME_ZONE)} ${dayAndMonth(message.openedAt, APP_TIME_ZONE)} · ${timeOfDay(message.openedAt, APP_TIME_ZONE)} – ${closing(message)}`,
  ]
  const { extraction } = message
  if (!hasContent(extraction)) return cutShort([...head, ...fallbackLines(message)].join('\n'), limit)

  const motive = extraction.motive
  const motiveLine = (): string[] => {
    if (motive === null) return []
    const text = plain(motive.text)
    return [`**A qué vino:** ${VISIT_MOTIVE_LABELS[motive.kind]}${text ? ` — ${lowerFirst(text)}` : ''}`]
  }
  const lists: Trimmable[] = [
    listOf('Qué hizo', workRows(extraction)),
    listOf('Qué encontró', findingRows(extraction)),
    listOf('Equipos y materiales', equipmentRows(extraction)),
    {
      rows: extraction.people.map(personLabel),
      render: (shown, cut) => [
        `**Quién más estaba:** ${extraction.people.length} ${extraction.people.length === 1 ? 'persona' : 'personas'}: ${[...shown, ...(cut ? [COMPLETE_IN_KLIMA] : [])].join('; ')}`,
      ],
    },
  ]
  let notes = extraction.notes === null ? [] : [`📝 ${plain(extraction.notes)}`]
  /** How many rows each list has lost. */
  const lost = lists.map(() => 0)

  const render = (): string => {
    const body = lists.flatMap((list, index) => {
      const shown = list.rows.slice(0, list.rows.length - (lost[index] ?? 0))
      const cut = (lost[index] ?? 0) > 0
      // A list with nothing in it, as it came, is not there; one cut to nothing says where it went.
      return list.rows.length === 0 ? [] : list.render(shown, cut)
    })
    return [...head, ...motiveLine(), ...body, ...notes].join('\n')
  }

  let content = render()
  while (content.length > limit) {
    // The longest list, by what it still shows, loses its last row.
    let longest = -1
    let longestSize = 0
    lists.forEach((list, index) => {
      const shown = list.rows.slice(0, list.rows.length - (lost[index] ?? 0))
      const size = shown.reduce((total, row) => total + row.length, 0)
      if (shown.length > 0 && size >= longestSize) {
        longest = index
        longestSize = size
      }
    })
    if (longest >= 0) {
      lost[longest] = (lost[longest] ?? 0) + 1
    } else if (notes.length > 0) {
      notes = []
    } else {
      break
    }
    content = render()
  }
  return cutShort(content, limit)
}

/** The line over a visit's files: the visit and who made it, as the design has it. */
export function formatVisitFilesCaption(openedAt: string, technicianName: string): string {
  return `📎 Visita · ${timeOfDay(openedAt, APP_TIME_ZONE)} · ${plain(technicianName)}`
}
