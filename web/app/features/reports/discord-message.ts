/**
 * The project's message of the day in its Discord thread: one per project and
 * day, written again with every report that arrives, in the office's order —
 * each report's moment, author, time and stamp; then its five points — what
 * was achieved, what comes next, people, supplies and equipment, what stops the
 * work. Each report's
 * files go in messages of their own, below it. Projects that share a terrain
 * share the day: each thread of the terrain gets the same reports, under a
 * header that names its project and the others.
 *
 * The SST's and the storekeeper's reports go in the same message, after the
 * site's moments, each as a block of its own labelled «🦺 Seguridad» or
 * «📦 Almacén»: they never fill a moment of the site's, which stays «sin
 * reporte» until a site report arrives.
 *
 * Pure on purpose: no Discord, no database, no clock (the time it is written
 * comes in `now`), no model. The server gathers the day and posts the result,
 * and the board shows the same text whole (`limit` without end).
 */
import type { Absence, CrewEntry, Overtime, SafetyObservation } from '~/features/reports/schemas'
import type { VarianceReason } from '~/features/reports/types'
import { APP_TIME_ZONE, APP_UTC_OFFSET } from '~/config/app'
import {
  CHECKLIST_TITLES,
  ChecklistItem,
  NoteMarker,
  notesSay,
  pointOfBlocker,
  pointOfObservation,
  SafetyPoint,
  StorePoint,
} from '~/features/reports/checklist'
import {
  REPORT_MOMENT_LABELS,
  REPORT_TYPE_LABELS,
  SAFETY_OBSERVATION_LABELS,
  SITE_STATUS_LABELS,
  VARIANCE_REASON_SHORT_LABELS,
} from '~/features/reports/labels'
import { startedMoments } from '~/features/reports/moments'
import { ActivityStatus, ReportMoment, ReportType, SiteStatus } from '~/features/reports/types'
import { dayAndMonth, timeOfDay, weekdayName } from '~/utils/date'
import { joinedWithY } from '~/utils/string'

/** Discord rejects a message whose content is longer than this. */
export const DISCORD_CONTENT_LIMIT = 2000

/** What a report cut down to its first line ends with: the board shows it whole. */
const SHORTENED = ' … (completo en el tablero)'

/** An activity as the message lists it. */
interface DayActivity {
  description: string
  status: ActivityStatus
  progressPct: number | null
  varianceReason: VarianceReason | null
}

/** Something a report raised: what stops the work, or what an SST asks to correct. */
interface DayProblem {
  description: string
  category: VarianceReason
  /** Who answers for it, when it was said. */
  owner: string | null
  /** `YYYY-MM-DD`: for when, when it was said. */
  dueDate: string | null
}

/** One report of the day, as saved and as a review left it. */
interface DayReport {
  /** Whose report: the site's fills its moment, the others are blocks of their own. */
  type: ReportType
  moment: ReportMoment
  authorName: string
  capturedAt: string
  siteStatus: SiteStatus
  /** How far from the site it was written; null when that is not known. */
  siteDistanceM: number | null
  /** What the report holds: read by a review, or typed in the old form. */
  activities: DayActivity[]
  problems: DayProblem[]
  achievements: string[]
  crew: CrewEntry[]
  absences: Absence[]
  overtime: Overtime[]
  notes: string | null
  /** What its voice notes say, for a report no review has read. */
  transcripts: string[]
  /** What the resident typed instead of speaking. */
  residentText: string | null
  /** How many voice notes it carries. */
  voiceNotes: number
  /** An SST's: the talk's topic and how many attended, and what she saw. */
  safetyTopic: string | null
  talkAttendees: number | null
  safetyObservations: SafetyObservation[]
}

export interface DayMessage {
  projectCode: string
  projectName: string
  /** The code of every project of its terrain, its own included; just its own when it is alone. */
  siteCodes: string[]
  /** `YYYY-MM-DD`, the day in Bogotá. */
  reportDate: string
  /** Everything reported in its terrain that day, by anyone, in any order. */
  reports: DayReport[]
  /** When it is written: a moment that has not begun is not "sin reporte" yet. */
  now: Date
}

/** A piece of the message: a report, or a moment nobody reported. */
/** How a report's block is cut down to its first line when the day does not fit. */
interface Shortening {
  line: string
  /** When the report was captured: the oldest give way first, whoever wrote them. */
  capturedAt: string
  /** It tells of an accident or a near miss (a note «Seguridad: …»): it gives way last of all. */
  incident: boolean
}

interface Block {
  lines: string[]
  /** Null for what cannot be cut: a moment nobody reported. */
  shortening: Shortening | null
}

/**
 * Text a person typed or said, made safe to drop into the message: on one line,
 * with Discord's formatting characters escaped — otherwise a note could fake a
 * heading or a bold "resolved", or hide a link behind innocent text — and with
 * no mention left in it. `allowed_mentions` already keeps a mention from
 * pinging anyone; this keeps one from even showing as such.
 */
export function plain(text: string): string {
  return text
    .replace(/\s*[\r\n]+\s*/g, ' / ')
    .replace(/[\\*_~`|[\]()<>#]/g, (char) => `\\${char}`)
    .replace(/@(everyone|here)/gi, '@​$1')
    .trim()
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** `800 m`, `4,2 km`. */
function distance(meters: number): string {
  const rounded = Math.round(meters)
  if (rounded < 1000) return `${rounded} m`
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`
}

function stamp(report: DayReport): string {
  const label = SITE_STATUS_LABELS[report.siteStatus]
  if (report.siteStatus === SiteStatus.OFF_SITE && report.siteDistanceM !== null) {
    return `${label} (a ${distance(report.siteDistanceM)})`
  }
  return label
}

/** «Mañana» for a site report, «Seguridad» or «Almacén» for the others: what its files are posted under too. */
export function reportLabel(report: Pick<DayReport, 'type' | 'moment'>): string {
  return report.type === ReportType.SITE
    ? REPORT_MOMENT_LABELS[report.moment]
    : REPORT_TYPE_LABELS[report.type]
}

/** The mark before a block that is not the site's. */
const TYPE_MARKS: Record<ReportType, string> = {
  [ReportType.SITE]: '',
  [ReportType.SAFETY]: '🦺 ',
  [ReportType.STORE]: '📦 ',
}

function header(report: DayReport): string {
  const time = timeOfDay(report.capturedAt, APP_TIME_ZONE)
  const label = `${TYPE_MARKS[report.type]}**${reportLabel(report)}** · ${plain(report.authorName)} · ${time}`
  // The store's block names who and when: where it was said adds nothing to the store's day.
  return report.type === ReportType.STORE ? label : `${label} · 📍 ${stamp(report)}`
}

const ACTIVITY_MARKS: Record<ActivityStatus, string> = {
  [ActivityStatus.DONE]: '✅',
  // Worked on: how far it got follows it.
  [ActivityStatus.PARTIAL]: '✅',
  [ActivityStatus.NOT_DONE]: '❌',
  [ActivityStatus.PLANNED]: '🔜',
}

function activityLine(activity: DayActivity): string {
  const progress = activity.progressPct !== null ? ` — ${activity.progressPct} %` : ''
  const reason = activity.varianceReason
    ? ` (${VARIANCE_REASON_SHORT_LABELS[activity.varianceReason]})`
    : ''
  return `• ${ACTIVITY_MARKS[activity.status]} ${plain(activity.description)}${progress}${reason}`
}

/** Hours as people say them: `2 h`, `1,5 h`. */
function hours(value: number): string {
  return `${String(value).replace('.', ',')} h`
}

function because(reason: string | null): string {
  return reason ? ` (${plain(reason)})` : ''
}

function crewLine(crew: CrewEntry[]): string[] {
  if (crew.length === 0) return []
  const byCompany = new Map<string, number>()
  for (const entry of crew) {
    const company = plain(entry.company)
    byCompany.set(company, (byCompany.get(company) ?? 0) + entry.count)
  }
  return [`• Gente: ${[...byCompany].map(([company, count]) => `${company} ${count}`).join(' · ')}`]
}

function absencesLine(absences: Absence[]): string[] {
  if (absences.length === 0) return []
  const items = absences.map(
    (item) =>
      `${item.count}${item.who ? ` ${plain(item.who)}` : ''} de ${plain(item.company)}${because(item.reason)}`,
  )
  return [`• Faltaron: ${items.join(' · ')}`]
}

function overtimeLine(overtime: Overtime[]): string[] {
  if (overtime.length === 0) return []
  const items = overtime.map((item) => {
    const who = item.who ? plain(item.who) : item.people === 1 ? 'persona' : 'personas'
    return `${item.people} ${who}, ${hours(item.hours)}${because(item.reason)}`
  })
  return [`• Horas extra: ${items.join(' · ')}`]
}

function section(title: string, lines: string[]): string[] {
  return lines.length > 0 ? [`**${title}**`, ...lines] : []
}

function problemLine(problem: DayProblem): string {
  return `• ⚠️ ${capitalized(plain(problem.description))} (${VARIANCE_REASON_SHORT_LABELS[problem.category]})`
}

/** «— Construyendo, para el 1 de diciembre»: who and for when, as far as they were said. */
function whoAndWhen(problem: DayProblem): string {
  const when = problem.dueDate
    ? `para el ${dayAndMonth(`${problem.dueDate}T12:00:00${APP_UTC_OFFSET}`, APP_TIME_ZONE)}`
    : null
  const said = [problem.owner ? plain(problem.owner) : null, when].filter((part) => part !== null)
  return said.length > 0 ? ` — ${said.join(', ')}` : ''
}

function pendingLine(problem: DayProblem): string {
  return `• 🔧 ${capitalized(plain(problem.description))}${whoAndWhen(problem)}`
}

/** «Trabajo en alturas — 22 personas», or whichever half was said. */
function talkLines(report: DayReport): string[] {
  const people =
    report.talkAttendees === null
      ? null
      : `${report.talkAttendees} ${report.talkAttendees === 1 ? 'persona' : 'personas'}`
  const topic = report.safetyTopic ? plain(report.safetyTopic) : null
  const said = [topic, people].filter((part) => part !== null)
  return said.length > 0 ? [`• ${said.join(' — ')}`] : []
}

function observationLine(observation: SafetyObservation): string {
  const where = observation.area ? ` — ${plain(observation.area)}` : ''
  return `• ⚠️ ${capitalized(plain(observation.description))} (${SAFETY_OBSERVATION_LABELS[observation.kind]})${where}`
}

/** The notes, a line each: a store report keeps one per thing it names. */
function noteLines(notes: string | null): string[] {
  return (notes ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `📝 ${plain(line)}`)
}

/**
 * An SST's report, by its points: the talk, protection and permits, hazards,
 * what to correct (incidents are in its notes, with their marker).
 */
function safetyLines(report: DayReport): string[] {
  const observed = (point: SafetyPoint) =>
    report.safetyObservations
      .filter((observation) => pointOfObservation(observation.kind) === point)
      .map(observationLine)
  return [
    ...section(CHECKLIST_TITLES[SafetyPoint.TALK], talkLines(report)),
    ...section(CHECKLIST_TITLES[SafetyPoint.PROTECTION], observed(SafetyPoint.PROTECTION)),
    ...section(CHECKLIST_TITLES[SafetyPoint.HAZARDS], observed(SafetyPoint.HAZARDS)),
    // Every blocker a safety report opened is a pending item of safety: the database opens it no other.
    ...section(CHECKLIST_TITLES[SafetyPoint.PENDING], report.problems.map(pendingLine)),
    ...noteLines(report.notes),
  ]
}

/** A storekeeper's report: what does not add up, then what moved, runs low or is expected, from its notes. */
function storeLines(report: DayReport): string[] {
  return [
    ...section(CHECKLIST_TITLES[StorePoint.ISSUES], report.problems.map(problemLine)),
    ...noteLines(report.notes),
  ]
}

/**
 * What the report holds, by the five points the resident was asked for: what
 * was achieved, what comes next, people, supplies and equipment, what stops the
 * work. What a review read in it, or what the old form had typed in it (that
 * one is never reviewed). Empty for a report nothing structured is known of yet.
 */
function siteLines(report: DayReport): string[] {
  const planned = (activity: DayActivity) => activity.status === ActivityStatus.PLANNED
  const problemsOf = (point: ChecklistItem) =>
    report.problems.filter((problem) => pointOfBlocker(problem.category) === point)
  const lines = [
    ...section(CHECKLIST_TITLES[ChecklistItem.DONE], [
      ...report.activities.filter((activity) => !planned(activity)).map(activityLine),
      ...report.achievements.map((achievement) => `• 🏆 ${capitalized(plain(achievement))}`),
    ]),
    ...section(
      CHECKLIST_TITLES[ChecklistItem.PLAN],
      report.activities.filter(planned).map(activityLine),
    ),
    ...section(CHECKLIST_TITLES[ChecklistItem.PEOPLE], [
      ...crewLine(report.crew),
      ...absencesLine(report.absences),
      ...overtimeLine(report.overtime),
    ]),
    ...section(
      CHECKLIST_TITLES[ChecklistItem.SUPPLIES],
      problemsOf(ChecklistItem.SUPPLIES).map(problemLine),
    ),
    ...section(
      CHECKLIST_TITLES[ChecklistItem.BLOCKERS],
      problemsOf(ChecklistItem.BLOCKERS).map(problemLine),
    ),
  ]
  return report.notes ? [...lines, `📝 ${plain(report.notes)}`] : lines
}

/** What was said, as said: for a report with nothing structured in it yet. */
function saidLines(report: DayReport): string[] {
  const lines = [
    ...report.transcripts.map((transcript) => `🎙️ ${plain(transcript)}`),
    ...(report.residentText ? [`📝 ${plain(report.residentText)}`] : []),
  ]
  if (lines.length > 0) return lines
  // Photos alone follow in their own message: there is nothing to say of them here.
  return report.voiceNotes > 0 ? ['(solo audio)'] : []
}

const READ_LINES: Record<ReportType, (report: DayReport) => string[]> = {
  [ReportType.SITE]: siteLines,
  [ReportType.SAFETY]: safetyLines,
  [ReportType.STORE]: storeLines,
}

function reportBlock(report: DayReport): Block {
  const read = READ_LINES[report.type](report)
  return {
    lines: [header(report), ...(read.length > 0 ? read : saidLines(report))],
    shortening: {
      line: `${header(report)}${SHORTENED}`,
      capturedAt: report.capturedAt,
      incident: notesSay(report.notes, NoteMarker.SAFETY),
    },
  }
}

/** A report's block, then the next: single lines run together, anything longer stands apart. */
function render(title: string, blocks: Block[]): string {
  let body = ''
  blocks.forEach((block, index) => {
    const previous = blocks[index - 1]
    if (previous) body += previous.lines.length === 1 && block.lines.length === 1 ? '\n' : '\n\n'
    body += block.lines.join('\n')
  })
  return body ? `${title}\n\n${body}` : title
}

/**
 * The message within `limit`: when the day does not fit, reports are cut down
 * to their first line, one by one, until it does — the oldest first by when
 * they were captured, whatever their kind (the site's, the SST's or the
 * store's), wherever the message shows them; and a report that tells of an
 * accident or a near miss only once every other has been cut. All their first
 * lines stay, so the thread still shows who reported and when; the board has
 * the rest. Only a day of first lines alone too long for Discord is cut short.
 */
function fitDayMessage(title: string, blocks: Block[], limit: number): string {
  const fitted = [...blocks]
  let content = render(title, fitted)
  const order = blocks
    .flatMap((block, index) => (block.shortening ? [{ index, ...block.shortening }] : []))
    .sort(
      (a, b) =>
        Number(a.incident) - Number(b.incident) ||
        Date.parse(a.capturedAt) - Date.parse(b.capturedAt),
    )

  for (const { index, line } of order) {
    if (content.length <= limit) break
    fitted[index] = { lines: [line], shortening: null }
    content = render(title, fitted)
  }

  if (content.length <= limit) return content
  return `${content.slice(0, limit - SHORTENED.length - 1)}\n${SHORTENED.trimStart()}`
}

/** « (con 0055 y 0056)»: the other projects of the terrain; nothing for a project alone. */
function company(day: DayMessage): string {
  const others = day.siteCodes.filter((code) => code !== day.projectCode).map(plain)
  return others.length > 0 ? ` (con ${joinedWithY(others)})` : ''
}

export function formatDayMessage(day: DayMessage, limit = DISCORD_CONTENT_LIMIT): string {
  // Noon in Bogotá, so the day named is the day meant whatever the server's zone.
  const noon = `${day.reportDate}T12:00:00${APP_UTC_OFFSET}`
  const title = `**${plain(day.projectCode)} · ${plain(day.projectName)}**${company(day)} — ${weekdayName(noon, APP_TIME_ZONE)} ${dayAndMonth(noon, APP_TIME_ZONE)}`
  const started = startedMoments(day.reportDate, day.now)
  const byTime = [...day.reports].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  const isSite = (report: DayReport) => report.type === ReportType.SITE

  const siteBlocks = Object.values(ReportMoment).flatMap((moment): Block[] => {
    const reports = byTime.filter((report) => isSite(report) && report.moment === moment)
    if (reports.length > 0) return reports.map(reportBlock)
    if (!started.includes(moment)) return []
    return [{ lines: [`**${REPORT_MOMENT_LABELS[moment]}** · sin reporte`], shortening: null }]
  })
  const otherBlocks = byTime.filter((report) => !isSite(report)).map(reportBlock)

  return fitDayMessage(title, [...siteBlocks, ...otherBlocks], limit)
}
