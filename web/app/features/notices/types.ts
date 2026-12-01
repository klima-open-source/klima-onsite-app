/**
 * Notices: what the office sends to the people on the projects, each confirmed
 * with «Entendido» — short avisos, and the office report of Mondays, Wednesdays
 * and Fridays, by audio or text, which also goes to each project's Discord
 * thread. The rules are in `notices.ts`; the database side in
 * `supabase/migrations/20261130020000_notices.sql` and
 * `20261130100000_office_reports.sql`.
 */

import type { AppError } from '~/core/errors'

/** What a notice is. Same values as the database's `notice_kind`. */
export enum NoticeKind {
  NOTICE = 'aviso',
  OFFICE_REPORT = 'reporte_oficina',
}

/** Which notices a list asks for: those sent to the caller, or those the caller sent. */
export enum NoticeBox {
  RECEIVED = 'recibidos',
  SENT = 'enviados',
}

/** The parts of the form a notice is sent in: the same names on both sides. */
export enum NoticeFormField {
  ID = 'id',
  KIND = 'kind',
  BODY = 'body',
  PROJECT_IDS = 'projectIds',
  AUDIO = 'audio',
}

/** A notice as it reaches its recipient: on «Avisos de la oficina» until they confirm it. */
export interface ResidentNotice {
  id: string
  kind: NoticeKind
  /** Who sent it, as they were named when it went out. */
  authorName: string
  body: string
  createdAt: string
  /** When the resident's «Entendido» reached the server; null until then. */
  readAt: string | null
  /** An office report recorded as audio: it can be heard. */
  hasAudio: boolean
}

/** A notice as the office sees it: how many received it and how many confirmed it. */
export interface SentNotice {
  id: string
  kind: NoticeKind
  authorName: string
  body: string
  createdAt: string
  recipients: number
  read: number
  hasAudio: boolean
  /** Chosen projects whose Discord thread should have it and does not: «Reintentar». */
  unpostedProjects: number
  /** Chosen projects that have no Discord thread yet: nothing to retry until they do. */
  threadlessProjects: number
  /** Sent by the person asking: only its sender posts it again. */
  mine: boolean
}

/** An active project a notice can go to, and the people it would reach there. */
export interface NoticeAudience {
  projectId: string
  name: string
  /** Whether «Todos» includes it: every active project that is not a test. */
  inAll: boolean
  residentIds: string[]
}

/** Where a notice stands on one chosen project's Discord thread. */
export interface NoticeThreadPost {
  /** Null while the project has no thread (or the caller cannot read it). */
  threadId: string | null
  /** Set once the thread has the notice. */
  discordMessageId: string | null
}

/**
 * Where a notice went out on Discord: the chosen projects it goes to there, how
 * many threads have it, and how many projects have no thread yet. The rest are
 * posts that failed. A notice from before office reports goes to none.
 */
export interface NoticePublication {
  posted: number
  projects: number
  threadless: number
}

/** What sending a notice did. */
export interface NoticeDelivery extends NoticePublication {
  id: string
  /** The people it went to, fixed now: someone who joins a project later does not get it. */
  recipients: number
  /** Phones the notification reached. The notice waits for every recipient either way. */
  pushed: number
}

/** What a notice says, as it goes out to a Discord thread. */
export interface NoticeContent {
  kind: NoticeKind
  authorName: string
  body: string
  createdAt: string
}

/** A notice's Discord message, and its whole text to attach when the message had to be cut. */
export interface NoticeDiscordMessage {
  content: string
  fullText: string | null
}

/** The notices kept on the phone for use without signal, and whose they are. */
export interface StoredNotices {
  userId: string
  notices: ResidentNotice[]
}

/** Whom a notice is for, as the office chooses it. */
export enum NoticeScope {
  ALL = 'todos',
  PROJECTS = 'proyectos',
}

/** What the «Ver quién falta» panel of one sent notice shows: always about that notice alone. */
export interface MissingReaders {
  noticeId: string
  isLoading: boolean
  names: string[] | null
  error: AppError | null
}
