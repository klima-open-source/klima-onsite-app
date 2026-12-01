/**
 * Notices: what a notice's notification and Discord message say, which ones a
 * resident still sees, who owes the office report, how the office reads the
 * confirmations, and how the «Entendido» waiting on the phone go out. Pure
 * rules; the phone's side is `useNotices`, the server's
 * `server/utils/send-notice.ts`.
 */
import type {
  NoticeAudience,
  NoticeContent,
  NoticeDiscordMessage,
  NoticePublication,
  NoticeThreadPost,
  ResidentNotice,
  SentNotice,
} from '~/features/notices/types'
import type { PushMessage } from '~/features/reports/schemas'
import type { ErrorCode } from '~/core/errors'
import { APP_TIME_ZONE } from '~/config/app'
import { normalizeError } from '~/core/errors'
import { NoticeKind } from '~/features/notices/types'
import { DISCORD_CONTENT_LIMIT, plain } from '~/features/reports/discord-message'
import { formatDay } from '~/features/schedule/compare'
import { UserRole } from '~/types/user'
import { addDays, dayAndMonth, timeOfDay, todayIn, weekdayName } from '~/utils/date'

export const NOTICE_MAX_LENGTH = 500
/** An office report tells a week; the database holds it to the same. */
export const OFFICE_REPORT_MAX_LENGTH = 4000
/** Monday, Wednesday and Friday, as `getUTCDay` counts them on a calendar date. */
const OFFICE_REPORT_DAYS = [1, 3, 5] as const

/**
 * Who owes the office report: the project engineers and the regional leaders.
 * Quality and the coordinators may send one, and owe none.
 */
const OWES_OFFICE_REPORT: readonly UserRole[] = [UserRole.ADMIN, UserRole.REGIONAL_LEADER]

/**
 * Who may send to «Todos»: whoever reads every project (`is_supervisor()` in the
 * database). A regional leader sends to the projects of her regions only.
 */
const SENDS_TO_ALL: readonly UserRole[] = [UserRole.ADMIN, UserRole.COORDINATOR, UserRole.QUALITY]

/** What a notice's notification is titled with, before the sender's first name. */
const NOTICE_PUSH_TITLES: Record<NoticeKind, string> = {
  [NoticeKind.NOTICE]: 'Aviso',
  [NoticeKind.OFFICE_REPORT]: 'Reporte de oficina',
}

/** What a Discord message cut to fit ends with: the whole text goes attached. */
const CUT_FOR_DISCORD = ' … (completo en el archivo adjunto)'
/** A notice nobody confirmed stops showing to the resident after this; the office still sees it unread. */
export const NOTICE_VISIBLE_DAYS = 7
/** Longer texts are cut in the notification; the home screen shows them whole. */
export const NOTICE_PUSH_BODY_MAX = 140

/** Per person, so the next one to pick up the phone never sends someone else's. */
export const NOTICE_ACKS_STORAGE_PREFIX = 'klima:notice-acks:'

/** Where tapping the notification leads: the home screen, where the notice waits for its «Entendido». */
const NOTICE_URL = '/'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * «Aviso de Karol» or «Reporte de oficina de Karol», and the text on one line,
 * cut to fit a notification.
 */
export function noticePush(
  kind: NoticeKind,
  authorName: string,
  body: string,
): { title: string; body: string } {
  const [firstName] = authorName.trim().split(/\s+/)
  const label = NOTICE_PUSH_TITLES[kind]
  const text = body.replace(/\s+/g, ' ').trim()
  // By characters, not UTF-16 units, so an emoji is never cut in half.
  const characters = Array.from(text)

  return {
    title: firstName ? `${label} de ${firstName}` : label,
    body:
      characters.length > NOTICE_PUSH_BODY_MAX
        ? `${characters.slice(0, NOTICE_PUSH_BODY_MAX - 1).join('')}…`
        : text,
  }
}

/**
 * The notification for a notice. Its tag is the notice's own, so the same
 * notice arriving twice replaces itself on the phone.
 */
export function noticeMessage(
  noticeId: string,
  kind: NoticeKind,
  authorName: string,
  body: string,
): PushMessage {
  return { ...noticePush(kind, authorName, body), url: NOTICE_URL, tag: `notice:${noticeId}` }
}

/** The oldest a notice can be and still show on a resident's home screen. */
export function noticeCutoff(now: Date): Date {
  return new Date(now.getTime() - NOTICE_VISIBLE_DAYS * DAY_MS)
}

/**
 * The notices to show on the home screen, newest first: not confirmed, not
 * waiting to send a confirmation the person already gave, and under a week old.
 */
export function visibleNotices(
  notices: readonly ResidentNotice[],
  pendingAcks: readonly string[],
  now: Date,
): ResidentNotice[] {
  const cutoff = noticeCutoff(now).getTime()
  return notices
    .filter(
      (notice) =>
        notice.readAt === null &&
        !pendingAcks.includes(notice.id) &&
        Date.parse(notice.createdAt) >= cutoff,
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

/** Whether `today` (`YYYY-MM-DD`, the day in Colombia) is a day of the office report. */
export function isOfficeReportDay(today: string): boolean {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  return OFFICE_REPORT_DAYS.some((day) => day === weekday)
}

/** Whether `role` owes the office report, and so is offered its reminder. */
export function owesOfficeReport(role: UserRole | undefined): boolean {
  return !!role && OWES_OFFICE_REPORT.includes(role)
}

/**
 * Whether «Hoy toca el reporte de oficina.» shows: on its days, to whoever owes
 * it, until they sent one of their own that day in Colombia.
 */
export function officeReportDue(
  role: UserRole | undefined,
  sent: readonly SentNotice[],
  today: string,
): boolean {
  if (!owesOfficeReport(role) || !isOfficeReportDay(today)) return false
  return !sent.some(
    (notice) =>
      notice.mine &&
      notice.kind === NoticeKind.OFFICE_REPORT &&
      todayIn(APP_TIME_ZONE, new Date(notice.createdAt)) === today,
  )
}

/** What the composer holds that only the screen has: a reload would lose it. */
export interface ComposerWork {
  recording: boolean
  sending: boolean
  /** An office report recorded and not sent yet. */
  audioHeld: boolean
  typed: string
  /** The «¿Enviar a…?» confirmation is open. */
  confirming: boolean
}

/**
 * Whether reloading the page now would lose something the composer holds: a
 * new version of the app waits for it (`useReportGuard().unsaved`).
 */
export function composerHoldsWork(work: ComposerWork): boolean {
  return (
    work.recording || work.sending || work.audioHeld || work.confirming || work.typed.trim() !== ''
  )
}

/** Whether «Todos» is offered: the database refuses it to anyone else. */
export function sendsToAll(role: UserRole | undefined): boolean {
  return !!role && SENDS_TO_ALL.includes(role)
}

/** «1 obra», «3 obras». */
export function projectCount(count: number): string {
  return `${count} ${count === 1 ? 'obra' : 'obras'}`
}

/**
 * How a notice's projects stand on Discord, from each one's thread and post: a
 * project with no thread yet is told apart from a post that failed, which is
 * the only thing «Reintentar» can fix.
 */
export function discordPublication(projects: readonly NoticeThreadPost[]): NoticePublication {
  const unposted = projects.filter((project) => project.discordMessageId === null)
  return {
    posted: projects.length - unposted.length,
    projects: projects.length,
    threadless: unposted.filter((project) => project.threadId === null).length,
  }
}

/** Projects whose thread should have the notice and does not: what «Reintentar» posts to. */
export function missingOnDiscord(publication: NoticePublication): number {
  return publication.projects - publication.posted - publication.threadless
}

/** «No salió a Discord en 3 obras.», «No salió a Discord en 1 obra.» */
export function missingOnDiscordLine(count: number): string {
  return `No salió a Discord en ${projectCount(count)}.`
}

/** «3 obras no tienen hilo de Discord.», «1 obra no tiene hilo de Discord.» */
export function threadlessLine(count: number): string {
  return count === 1
    ? '1 obra no tiene hilo de Discord.'
    : `${count} obras no tienen hilo de Discord.`
}

/**
 * What a notice says in a project's Discord thread: who sent it — and, for an
 * office report, the day in Colombia — then the text, made safe (`plain`: no
 * mention, no formatting). A text too long for one message is cut, and handed
 * back whole to go attached: nothing written is lost on the way.
 */
export function noticeDiscordMessage(
  notice: NoticeContent,
  limit = DISCORD_CONTENT_LIMIT,
): NoticeDiscordMessage {
  const author = plain(notice.authorName)
  const header =
    notice.kind === NoticeKind.OFFICE_REPORT
      ? `🏢 **Reporte de oficina** — ${author} · ${weekdayName(notice.createdAt, APP_TIME_ZONE)} ${dayAndMonth(notice.createdAt, APP_TIME_ZONE)}`
      : `📣 **Aviso de la oficina** — ${author}`
  const whole = `${header}\n${plain(notice.body)}`
  if (whole.length <= limit) return { content: whole, fullText: null }

  // Cut what was written, not its escaped form: an escape is never split.
  const budget = limit - header.length - 1 - CUT_FOR_DISCORD.length
  const characters = Array.from(notice.body)
  let kept = budget
  let text = plain(characters.slice(0, kept).join(''))
  while (text.length > budget && kept > 0) {
    kept -= text.length - budget
    text = plain(characters.slice(0, Math.max(kept, 0)).join(''))
  }
  return { content: `${header}\n${text}${CUT_FOR_DISCORD}`, fullText: notice.body }
}

/** «12 de 15 lo leyeron», «Todos lo leyeron», «Nadie lo ha leído». */
export function readSummary(read: number, recipients: number): string {
  if (read === 0) return 'Nadie lo ha leído'
  if (read >= recipients) return 'Todos lo leyeron'
  return `${read} de ${recipients} lo leyeron`
}

/**
 * How many people a notice would reach: each once, however many of the
 * projects they are on. `projectIds` null is «Todos». The same rule as the
 * database's `post_notice`, so the office confirms the number it will see.
 */
export function audienceSize(
  audience: readonly NoticeAudience[],
  projectIds: readonly string[] | null,
): number {
  const people = new Set<string>()
  for (const project of audience) {
    const included = projectIds === null ? project.inAll : projectIds.includes(project.projectId)
    if (included) for (const id of project.residentIds) people.add(id)
  }
  return people.size
}

/** «Hoy, 7:42 a. m.», «Ayer, 5:10 p. m.» or «23/11/2026, 7:42 a. m.», by the day in Colombia. */
export function noticeTime(createdAt: string, now: Date): string {
  const day = todayIn(APP_TIME_ZONE, new Date(createdAt))
  const today = todayIn(APP_TIME_ZONE, now)
  const time = timeOfDay(createdAt, APP_TIME_ZONE)

  if (day === today) return `Hoy, ${time}`
  if (day === addDays(today, -1)) return `Ayer, ${time}`
  return `${formatDay(day)}, ${time}`
}

/**
 * What the office is told when a notice could not be sent. Only a refusal of
 * the notice itself is passed on; anything else gets one plain sentence,
 * because the server's own wording may promise a retry, and nothing retries a
 * notice: whoever sent it has to send it again.
 */
export function sendFailureMessage(err: unknown): string {
  const failure = normalizeError(err)
  return failure.code === 'BAD_REQUEST'
    ? failure.message
    : 'No se pudo enviar el aviso. Revisa tu conexión e inténtalo de nuevo.'
}

/** Refusals no retry will change: the confirmation is let go instead of kept forever. */
const FINAL_ACK_FAILURES: readonly ErrorCode[] = ['FORBIDDEN', 'NOT_FOUND', 'BAD_REQUEST']

/**
 * Sends the «Entendido» waiting on the phone, oldest first, and returns the
 * ones that are done: taken by the server, or refused for good. Stops at the
 * first failure that signal or a new sign-in could fix, keeping it and the
 * rest. Before each one it checks that whoever gave them is still the one
 * signed in: the server credits a confirmation to the session that sends it.
 */
export async function sendAcks(
  pending: readonly string[],
  send: (noticeId: string) => Promise<void>,
  stillOwner: () => boolean,
): Promise<string[]> {
  const done: string[] = []
  for (const noticeId of pending) {
    if (!stillOwner()) break
    try {
      await send(noticeId)
    } catch (err) {
      if (!FINAL_ACK_FAILURES.includes(normalizeError(err).code)) break
    }
    done.push(noticeId)
  }
  return done
}
