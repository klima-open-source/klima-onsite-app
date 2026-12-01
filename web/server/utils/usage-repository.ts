/**
 * Where the app's usage events are kept: every read and write of them, and the
 * only file that knows their table and functions.
 *
 * Every call carries the caller's own session. The database decides who may
 * record (anyone, in their own name) and who may read (coordinators and
 * admins); nothing here filters on its own authority.
 */
import type { H3Event } from 'h3'
import type { UsageRecord } from '~/features/usage/events'
import type { DayRange, UsageByUser, UsageSummary } from '~/features/usage/types'
import { z } from 'zod'
import { Platform } from '~/features/usage/types'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  RECORD_USAGE_EVENTS = '/rpc/record_usage_events',
  USAGE_SUMMARY = '/rpc/usage_summary',
  USAGE_BY_USER = '/rpc/usage_by_user',
}

/** Every resident, a few dozen; a guard, not a page size. */
const MAX_PEOPLE = 1_000

const Count = z.number().int()

/**
 * Saves a batch in the caller's name. One already saved is skipped, so a batch
 * sent again after a lost answer, or once more after the page was closed, is
 * harmless.
 */
export async function saveUsageEvents(
  event: H3Event,
  events: readonly UsageRecord[],
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_USAGE_EVENTS, {
    method: 'POST',
    body: { p_events: events },
  })
}

const SummaryRowSchema = z.object({
  active_users: Count,
  installed_users: Count,
  reports_sent: Count,
  median_seconds_to_send: Count.nullable(),
  pct_sent_with_missing: Count.nullable(),
  pct_inaudible_reviews: Count.nullable(),
  mic_denied_users: Count,
  offline_sends: Count,
  install_prompts_shown: Count,
  install_accepted: Count,
  reminder_opt_ins: Count,
})

/** The residents' use of the app over the range, in one set of numbers. */
export async function loadUsageSummary(event: H3Event, range: DayRange): Promise<UsageSummary> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.USAGE_SUMMARY, {
    method: 'POST',
    body: { p_from: range.from, p_to: range.to },
  })
  const [row] = z.tuple([SummaryRowSchema]).parse(rows)
  return {
    activeUsers: row.active_users,
    installedUsers: row.installed_users,
    reportsSent: row.reports_sent,
    medianSecondsToSend: row.median_seconds_to_send,
    pctSentWithMissing: row.pct_sent_with_missing,
    pctInaudibleReviews: row.pct_inaudible_reviews,
    micDeniedUsers: row.mic_denied_users,
    offlineSends: row.offline_sends,
    installPromptsShown: row.install_prompts_shown,
    installAccepted: row.install_accepted,
    reminderOptIns: row.reminder_opt_ins,
  }
}

const ByUserRowSchema = z.object({
  user_id: z.string(),
  full_name: z.string(),
  last_open_at: z.string().nullable(),
  opens: Count,
  reports_sent: Count,
  median_seconds_to_send: Count.nullable(),
  missing_rate: Count.nullable(),
  installed: z.boolean(),
  platform: z.enum(Platform).nullable(),
})

/** Every resident's use over the range, most recently opened first; never opened, last. */
export async function loadUsageByUser(event: H3Event, range: DayRange): Promise<UsageByUser[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.USAGE_BY_USER, {
    method: 'POST',
    query: { limit: MAX_PEOPLE },
    body: { p_from: range.from, p_to: range.to },
  })
  return z
    .array(ByUserRowSchema)
    .parse(rows)
    .map((row) => ({
      userId: row.user_id,
      name: row.full_name,
      lastOpenAt: row.last_open_at,
      opens: row.opens,
      reportsSent: row.reports_sent,
      medianSecondsToSend: row.median_seconds_to_send,
      missingRate: row.missing_rate,
      installed: row.installed,
      platform: row.platform,
    }))
}
