/**
 * Where the decisions on the terms are kept: every read and write of them, and
 * the only file that knows their functions.
 *
 * Every call carries the caller's own session. The database takes who decides,
 * their name and role from it, checks the text is the one currently published
 * and stamps the time: nothing here names a person or a moment.
 */
import type { H3Event } from 'h3'
import type { TermsDecisionSchema } from '~/features/terms/schemas'
import type { TermsDecision } from '~/features/terms/types'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { TERMS_TEXT } from '~/features/terms/text'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  RECORD_TERMS_DECISION = '/rpc/record_terms_decision',
  MY_TERMS_STATUS = '/rpc/my_terms_status',
}

/** The SHA-256 of a text, in hex: what `terms_versions` keeps to prove which words were accepted. */
export function termsSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** The terms cannot be offered yet: not published, or still missing what legal fills. */
export function termsUnavailable() {
  const message = 'Los términos aún no están publicados.'
  return createError({ statusCode: 503, statusMessage: 'SERVER_ERROR', data: { status: 'SERVER_ERROR', message } })
}

const StatusRowSchema = z.object({
  current_version: z.string().nullable(),
  decided_version: z.string().nullable(),
  accepted: z.boolean().nullable(),
  decided_at: z.string().nullable(),
})

/**
 * The newest published version (null when none is) and the caller's last
 * decision (null when she never decided).
 */
export async function loadTermsStatus(
  event: H3Event,
): Promise<{ current: string | null; decision: TermsDecision | null }> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.MY_TERMS_STATUS, {
    method: 'POST',
    body: {},
  })
  const [row] = z.tuple([StatusRowSchema]).parse(rows)
  const decided =
    row.decided_version !== null && row.accepted !== null && row.decided_at !== null
      ? { version: row.decided_version, accepted: row.accepted, decidedAt: row.decided_at }
      : null
  return { current: row.current_version, decision: decided }
}

/**
 * Records the caller's decision on the text of this server. The hash is of the
 * text this server holds, never one the phone sends: the database accepts the
 * pair only if it is the published one.
 */
export async function recordTermsDecision(
  event: H3Event,
  input: z.infer<typeof TermsDecisionSchema>,
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_TERMS_DECISION, {
    method: 'POST',
    body: {
      p_version: input.version,
      p_text_sha256: termsSha256(TERMS_TEXT),
      p_accepted: input.accepted,
      p_platform: input.platform,
      p_app_version: input.appVersion,
      p_client_decided_at: input.clientDecidedAt,
    },
  })
}
