/**
 * Where the O&M alerts, the daily sweep's work and the record's daily head are kept: the only file that knows
 * their database functions (`20261202040000_oym_alerts.sql`).
 *
 * Every call carries the reminders robot's session (`token`): these functions check `is_reminder_bot()` first
 * and refuse anyone else, so nothing here is ever called with a person's token, and a refusal is the server's
 * own setup gone wrong (logged by the transport, retried by the next run). Rows are read with schemas over
 * `unknown`, never asserted. Nothing here logs what it sends, and nothing here is about where anyone was: an
 * alert's facts are counts, minutes and flags, read narrowly for its rule (`alertDetailOf`).
 */
import type { H3Event } from 'h3'
import type { LedgerCheck, LedgerHead, OmDayCounts, RaisedAlert } from '~/features/visits/alerts'
import type { ThreadRefusal } from '~~/server/utils/discord'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { alertDetailOf, AlertRule, AlertSeverity } from '~/features/visits/alerts'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  EVALUATE_VISIT_ALERTS = '/rpc/evaluate_visit_alerts',
  UNPOSTED_OM_ALERTS = '/rpc/unposted_om_alerts',
  SWEEP_OM_VISITS = '/rpc/sweep_om_visits',
  OM_VISITS_TO_EVALUATE = '/rpc/om_visits_to_evaluate',
  EVALUATE_FARM_ALERTS = '/rpc/evaluate_farm_alerts',
  CLAIM_OM_POSTS = '/rpc/claim_om_posts',
  NOTE_OM_POST = '/rpc/note_om_post',
  RELEASE_OM_POSTS = '/rpc/release_om_posts',
  RECORD_OM_THREAD_REFUSAL = '/rpc/record_om_thread_refusal',
  RECORD_OM_ALERT_POST = '/rpc/record_om_alert_post',
  RECORD_OM_DAILY_POST = '/rpc/record_om_daily_post',
  OM_LAST_PUBLISHED_HEAD = '/rpc/om_last_published_head',
  VERIFY_OM_LEDGER_SINCE = '/rpc/verify_om_ledger_since',
  OM_DAY_SUMMARY = '/rpc/om_day_summary',
}

/** The database's `om_daily_post_kind`. */
enum DailyPostKind {
  SUMMARY = 'resumen',
  HEAD = 'registro',
}

async function call(
  event: H3Event,
  token: string,
  rpc: Rpc,
  body: Record<string, unknown> = {},
): Promise<unknown> {
  return supabaseRequest(event, SupabaseApi.REST, rpc, { method: 'POST', body, accessToken: token })
}

const MessageIdSchema = z.string().regex(/^[0-9]+$/)

const RaisedAlertRowSchema = z.object({
  alert_id: z.guid(),
  rule: z.enum(AlertRule),
  severity: z.enum(AlertSeverity),
  person_name: z.string().nullable(),
  reporter_name: z.string().nullable(),
  project_code: z.string().nullable(),
  project_name: z.string().nullable(),
  opened_at: z.string().nullable(),
  detail: z.unknown(),
})

/**
 * Each row read for itself: one this code cannot read (a rule a later migration added before its code was
 * deployed, or a rollback) is skipped and logged by its id, and never takes the others with it.
 */
function raisedAlertsOf(rows: unknown): RaisedAlert[] {
  return z
    .array(z.unknown())
    .parse(rows)
    .flatMap((raw) => {
      const parsed = RaisedAlertRowSchema.safeParse(raw)
      if (!parsed.success) {
        const id = z.object({ alert_id: z.string() }).safeParse(raw)
        logger.error(
          'oym-alerts',
          new Error(
            `An alert this code cannot read was skipped (${id.success ? id.data.alert_id : 'no id'})`,
          ),
        )
        return []
      }
      const row = parsed.data
      return [
        {
          alertId: row.alert_id,
          rule: row.rule,
          severity: row.severity,
          personName: row.person_name,
          reporterName: row.reporter_name,
          farmLabel:
            row.project_code === null || row.project_name === null
              ? null
              : `${row.project_code} · ${row.project_name}`,
          openedAt: row.opened_at,
          detail: alertDetailOf(row.rule, row.detail),
        },
      ]
    })
}

/**
 * Evaluates one visit with what is known now (adding only what is new or higher) and returns its `alta` and
 * `media` alerts not posted yet. A test farm's are never returned.
 */
export async function evaluateVisitAlerts(
  event: H3Event,
  token: string,
  visitId: string,
): Promise<RaisedAlert[]> {
  return raisedAlertsOf(
    await call(event, token, Rpc.EVALUATE_VISIT_ALERTS, { p_visit_id: visitId }),
  )
}

/** Every `alta` and `media` alert not posted yet (the highest of each rule and subject, of the last week). */
export async function unpostedAlerts(
  event: H3Event,
  token: string,
  limit: number,
): Promise<RaisedAlert[]> {
  return raisedAlertsOf(await call(event, token, Rpc.UNPOSTED_OM_ALERTS, { p_limit: limit }))
}

const SweptRowSchema = z.object({ visit_id: z.guid(), closed_at: z.string(), capped: z.boolean() })

/** Closes the visits left open 12 h (`automatico`); `capped` when there were more technicians than one run takes. */
export async function closeStaleVisits(
  event: H3Event,
  token: string,
): Promise<{ closed: number; capped: boolean }> {
  const rows = z.array(SweptRowSchema).parse(await call(event, token, Rpc.SWEEP_OM_VISITS))
  return { closed: rows.length, capped: rows.some((row) => row.capped) }
}

/** The visits whose closing reached the server in the last 7 days, oldest first, at most `limit`. */
export async function visitsToEvaluate(
  event: H3Event,
  token: string,
  limit: number,
): Promise<string[]> {
  const rows = z
    .array(z.object({ visit_id: z.guid() }))
    .parse(await call(event, token, Rpc.OM_VISITS_TO_EVALUATE, { p_limit: limit }))
  return rows.map((row) => row.visit_id)
}

/** The farm's rules (a changed point, a doubtful one): how many alerts were added, and how many points or farms were left out. */
export async function evaluateFarmAlerts(
  event: H3Event,
  token: string,
): Promise<{ raised: number; skipped: number }> {
  const [row] = z
    .tuple([z.object({ raised: z.number().int(), skipped: z.number().int() })])
    .parse(await call(event, token, Rpc.EVALUATE_FARM_ALERTS))
  return row
}

/**
 * Claims these posts for the private channel before making them: the keys it claimed (another run holds the rest,
 * or they were recorded), each with the message it already went out as when a run died before recording it.
 * The database refuses a channel that is a farm's thread.
 */
export async function claimPosts(
  event: H3Event,
  token: string,
  keys: readonly string[],
  channelId: string,
): Promise<Array<{ key: string; messageId: string | null }>> {
  const rows = z
    .array(z.object({ key: z.string(), message_id: MessageIdSchema.nullable() }))
    .parse(await call(event, token, Rpc.CLAIM_OM_POSTS, { p_keys: keys, p_channel: channelId }))
  return rows.map((row) => ({ key: row.key, messageId: row.message_id }))
}

/** Keeps on its claim the message a post went out as, until it is recorded: a run that dies here posts nothing twice. */
export async function notePost(
  event: H3Event,
  token: string,
  key: string,
  messageId: string,
): Promise<void> {
  await call(event, token, Rpc.NOTE_OM_POST, { p_key: key, p_message_id: messageId })
}

/** Records that a farm's thread refused the bot: its unpublished visits wait a backoff, and auditors see it. */
export async function recordThreadRefusal(
  event: H3Event,
  token: string,
  projectId: string,
  threadId: string,
  refusal: Pick<ThreadRefusal, 'status' | 'code'>,
): Promise<void> {
  await call(event, token, Rpc.RECORD_OM_THREAD_REFUSAL, {
    p_project_id: projectId,
    p_thread_id: threadId,
    p_status: refusal.status,
    p_code: refusal.code,
  })
}

/** Gives back claims whose post failed, so that the next run tries them. */
export async function releasePosts(
  event: H3Event,
  token: string,
  keys: readonly string[],
): Promise<void> {
  await call(event, token, Rpc.RELEASE_OM_POSTS, { p_keys: keys })
}

/** Records the alert's message; the first one recorded stays and is what is answered. */
export async function recordAlertPost(
  event: H3Event,
  token: string,
  alertId: string,
  messageId: string,
): Promise<string> {
  return MessageIdSchema.parse(
    await call(event, token, Rpc.RECORD_OM_ALERT_POST, {
      p_alert_id: alertId,
      p_message_id: messageId,
    }),
  )
}

/** Records the day's summary message (once per day; the first stays). */
export async function recordDaySummaryPost(
  event: H3Event,
  token: string,
  day: string,
  messageId: string,
): Promise<string> {
  return MessageIdSchema.parse(
    await call(event, token, Rpc.RECORD_OM_DAILY_POST, {
      p_day: day,
      p_kind: DailyPostKind.SUMMARY,
      p_message_id: messageId,
      p_ledger_seq: null,
      p_ledger_hash: null,
      p_ledger_ok: null,
    }),
  )
}

/**
 * Records the day's head message: the link it published when the check held (where the next check starts), or
 * no link when it did not (the next check starts again from the last whole one).
 */
export async function recordLedgerHeadPost(
  event: H3Event,
  token: string,
  day: string,
  messageId: string,
  check: LedgerCheck,
): Promise<string> {
  const whole = check.ok && check.lastSeq !== null && check.lastHash !== null
  return MessageIdSchema.parse(
    await call(event, token, Rpc.RECORD_OM_DAILY_POST, {
      p_day: day,
      p_kind: DailyPostKind.HEAD,
      p_message_id: messageId,
      p_ledger_seq: whole ? check.lastSeq : null,
      p_ledger_hash: whole ? check.lastHash : null,
      p_ledger_ok: whole,
    }),
  )
}

const HeadRowSchema = z.object({ seq: z.number().int(), hash: z.string().regex(/^[0-9a-f]{64}$/) })

/** The last head published whole; null before the first. */
export async function lastPublishedHead(event: H3Event, token: string): Promise<LedgerHead | null> {
  const [row] = z
    .array(HeadRowSchema)
    .max(1)
    .parse(await call(event, token, Rpc.OM_LAST_PUBLISHED_HEAD))
  return row ?? null
}

const LedgerCheckRowSchema = z.object({
  ok: z.boolean(),
  checked: z.number().int(),
  broken_at: z.number().int().nullable(),
  unlinked: z.string().nullable(),
  last_seq: z.number().int().nullable(),
  last_hash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  complete: z.boolean(),
})

/** Checks the record from `head` (its hash first), at most `limit` links; from the first link without one. */
export async function verifyLedgerSince(
  event: H3Event,
  token: string,
  head: LedgerHead | null,
  limit: number,
): Promise<LedgerCheck> {
  const [row] = z.tuple([LedgerCheckRowSchema]).parse(
    await call(event, token, Rpc.VERIFY_OM_LEDGER_SINCE, {
      p_seq: head?.seq ?? null,
      p_hash: head?.hash ?? null,
      p_limit: limit,
    }),
  )
  return {
    ok: row.ok,
    brokenAt: row.broken_at,
    unlinked: row.unlinked,
    lastSeq: row.last_seq,
    lastHash: row.last_hash,
    complete: row.complete,
  }
}

const DaySummaryRowSchema = z.object({
  visits: z.number().int(),
  alta: z.number().int(),
  media: z.number().int(),
  baja: z.number().int(),
  low_rules: z.record(z.string(), z.number().int()),
})

/** The day's numbers (a Bogotá date), and the low alerts by rule; a rule the code does not know is left out. */
export async function daySummary(
  event: H3Event,
  token: string,
  day: string,
): Promise<{ counts: OmDayCounts; lows: Partial<Record<AlertRule, number>> }> {
  const [row] = z
    .tuple([DaySummaryRowSchema])
    .parse(await call(event, token, Rpc.OM_DAY_SUMMARY, { p_date: day }))
  const lows: Partial<Record<AlertRule, number>> = {}
  for (const rule of Object.values(AlertRule)) {
    const n = row.low_rules[rule]
    if (n !== undefined) lows[rule] = n
  }
  return { counts: { visits: row.visits, high: row.alta, medium: row.media, low: row.baja }, lows }
}
