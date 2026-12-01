/**
 * How the app is used: the events the phone records and what the office reads
 * from them on «Uso». The events themselves are in `events.ts`; the database
 * side in `supabase/migrations/20261130030000_usage_events.sql`.
 */

/** What kind of device an event came from. */
export enum Platform {
  ANDROID = 'android',
  /** iPhone and iPad, including an iPad that says it is a Mac. */
  IOS = 'ios',
  DESKTOP = 'desktop',
  OTHER = 'other',
}

/** What the server did with a batch: saved (or already had) and left out as malformed. */
export interface UsageReceipt {
  saved: number
  dropped: number
}

/**
 * The residents' use of the app over a range of days. Percentages are whole
 * numbers from 0 to 100, and null when there was nothing to count.
 */
export interface UsageSummary {
  activeUsers: number
  /** Opened it at least once from the home-screen icon. */
  installedUsers: number
  reportsSent: number
  /** From the first capture to ENVIAR, half of the reports took less. */
  medianSecondsToSend: number | null
  /** Of the reports the review had read, those sent with something missing. */
  pctSentWithMissing: number | null
  /** Reviews that could not make out what was said. */
  pctInaudibleReviews: number | null
  micDeniedUsers: number
  /** Sent with no signal: they left the phone when it came back. */
  offlineSends: number
  installPromptsShown: number
  installAccepted: number
  reminderOptIns: number
}

/** One resident's use of the app over the same range. */
export interface UsageByUser {
  userId: string
  name: string
  /** The last time they opened the app, up to the end of the range; null when never. */
  lastOpenAt: string | null
  opens: number
  reportsSent: number
  medianSecondsToSend: number | null
  /** Of their reviewed reports, the share sent with something missing (0–100). */
  missingRate: number | null
  /** Has opened it from the home-screen icon. */
  installed: boolean
  /** The device of their latest event. */
  platform: Platform | null
}

export interface UsageReport {
  summary: UsageSummary
  byUser: UsageByUser[]
}

/** The ranges the office can look at. */
export enum UsageRange {
  TODAY = 'hoy',
  WEEK = '7_dias',
  MONTH = '30_dias',
}

/** A range of Colombian days, both ends included, as `YYYY-MM-DD`. */
export interface DayRange {
  from: string
  to: string
}
