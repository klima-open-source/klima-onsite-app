/**
 * Where the decisions on the terms are kept: every read and write of them, and
 * the only file that knows their functions.
 *
 * Every call carries the caller's own session. The database takes who decides,
 * their name and role from it, checks the text is the one currently published
 * and stamps the time: nothing here names a person or a moment.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type { TermsDecisionSchema } from '~/features/terms/schemas'
import type { TermsDecision } from '~/features/terms/types'
import { createHash } from 'node:crypto'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { TERMS_TEXT } from '~/features/terms/text'
import { apiError } from '~~/server/utils/api-error'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  RECORD_TERMS_DECISION = '/rpc/record_terms_decision',
  MY_TERMS_STATUS = '/rpc/my_terms_status',
}

/** The SHA-256 of a text, in hex: what `terms_versions` keeps to prove which words were accepted. */
export function termsSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** What the server says when the terms cannot be offered yet: no text approved, or not the published one. */
export const TERMS_NOT_PUBLISHED = 'Los términos aún no están publicados.'

/** What it says when a decision names a version that is not the current one. */
export const TERMS_NOT_CURRENT = 'Esa versión de los términos ya no está vigente.'

/** The database's own refusals, in words that talk about the terms and not about reports. */
const CANNOT_DECIDE = 'No puedes aceptar los términos con esta cuenta.'

/** PostgREST's statuses for what `record_terms_decision` raises itself. */
enum Refusal {
  /** `22023`: the version or its hash is not the published one, or the id is not a retry. */
  INVALID = 400,
  /** `42501`: not a role of the app. */
  FORBIDDEN = 403,
}

const REFUSALS: Record<Refusal, [ErrorCode, string]> = {
  [Refusal.INVALID]: ['BAD_REQUEST', TERMS_NOT_CURRENT],
  [Refusal.FORBIDDEN]: ['FORBIDDEN', CANNOT_DECIDE],
}

const StatusRowSchema = z.object({
  current_version: z.string().nullable(),
  current_text_sha256: z.string().nullable(),
  decided_version: z.string().nullable(),
  accepted: z.boolean().nullable(),
  decided_at: z.string().nullable(),
})

/**
 * The newest published version with its text's hash (null when none is) and the
 * caller's last decision (null when she never decided).
 */
export async function loadTermsStatus(
  event: H3Event,
): Promise<{
  current: string | null
  currentSha256: string | null
  decision: TermsDecision | null
}> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.MY_TERMS_STATUS, {
    method: 'POST',
    body: {},
  })
  const [row] = z.tuple([StatusRowSchema]).parse(rows)
  const decided =
    row.decided_version !== null && row.accepted !== null && row.decided_at !== null
      ? { version: row.decided_version, accepted: row.accepted, decidedAt: row.decided_at }
      : null
  return { current: row.current_version, currentSha256: row.current_text_sha256, decision: decided }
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
  let refused: [ErrorCode, string] | undefined
  let cause: unknown

  await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_TERMS_DECISION, {
    method: 'POST',
    body: {
      p_id: input.id,
      p_version: input.version,
      p_text_sha256: termsSha256(TERMS_TEXT),
      p_accepted: input.accepted,
      p_platform: input.platform,
      p_app_version: input.appVersion,
      p_client_decided_at: input.clientDecidedAt,
    },
    tolerate: (err) => {
      const status = err instanceof FetchError ? err.response?.status : undefined
      refused =
        status === Refusal.INVALID || status === Refusal.FORBIDDEN ? REFUSALS[status] : undefined
      cause = err
      return refused !== undefined
    },
  })

  if (refused) {
    // A tolerated failure skips the transport's log, and a hash the database does
    // not know means this server and the published text have drifted apart.
    logger.error('terms', cause)
    throw apiError(...refused)
  }
}
