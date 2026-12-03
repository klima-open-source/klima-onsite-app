/**
 * The transport to Supabase's REST interfaces (PostgREST and Storage), and the
 * only file that knows how a call to them is authenticated.
 *
 * Every call carries the signed-in user's own token, never a service key — so
 * the row-level security policies in `supabase/migrations/` decide what each
 * request can read or write, and a bug in an endpoint cannot hand one resident
 * another project's data. The only requests with no user behind them, the
 * scheduled reminders', pass the robot account's token instead (`accessToken`),
 * and the database holds that account to the same rules.
 *
 * Responses come back as `unknown` on purpose. The repositories parse them with
 * a schema before using them: `$fetch<Row>()` would only *assert* the shape.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import { FetchError } from 'ofetch'
import { normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { apiError } from '~~/server/utils/api-error'

export enum SupabaseApi {
  REST = '/rest/v1',
  STORAGE = '/storage/v1',
}

export interface SupabaseRequest {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number>
  body?: Record<string, unknown> | Record<string, unknown>[] | Blob
  headers?: Record<string, string>
  responseType?: 'json' | 'blob'
  /**
   * Failures that are fine for this particular call — it then resolves to null
   * instead of throwing. Given the raw error, before it is translated.
   */
  tolerate?: (err: unknown) => boolean
  /** Whose token to send, when the request has no user: the reminders robot's. */
  accessToken?: string
}

/**
 * How long one call may take, a file of at most 4 MB included. A row or an RPC
 * answers in well under a second (Supabase stops a signed-in user's statement
 * after 8 s by default); this only stops a call that hangs, so a publish —
 * a few dozen of these one after another — ends as "try again later" inside
 * the server's 300 s (`nuxt.config.ts`) instead of being cut off by Vercel
 * halfway. One budget covers the whole call: the signal also ends ofetch's own
 * retry of a read.
 */
const SUPABASE_TIMEOUT_MS = 20_000

/**
 * What the user is told when Supabase refuses. Its own messages name tables,
 * policies and constraints — useful in the log, not on a resident's phone.
 */
const REFUSALS: Partial<Record<ErrorCode, string>> = {
  UNAUTHORIZED: 'Tu sesión venció. Inicia sesión de nuevo.',
  FORBIDDEN: 'No tienes acceso a este proyecto.',
  NOT_FOUND: 'No encontramos lo que buscabas.',
  CONFLICT: 'Este dato ya no es válido. Actualiza la lista de proyectos e intenta de nuevo.',
  BAD_REQUEST: 'El servidor no aceptó los datos del reporte.',
}

/**
 * Storage refusing to overwrite a file that is already there. Depending on the
 * Storage version this is a real 409 or a 400 whose body says 409.
 */
export function isStorageDuplicate(err: unknown): boolean {
  if (!(err instanceof FetchError)) return false
  if (err.response?.status === 409) return true

  const data: unknown = err.data
  return (
    typeof data === 'object' &&
    data !== null &&
    String((data as { statusCode?: unknown }).statusCode) === '409'
  )
}

/**
 * Storage answering that an object is not there. Depending on the Storage version this is a real
 * 404 or a 400 whose body says 404 (as for `isStorageDuplicate`).
 */
export function isStorageMissing(err: unknown): boolean {
  if (!(err instanceof FetchError)) return false
  if (err.response?.status === 404) return true

  const data: unknown = err.data
  return (
    typeof data === 'object' &&
    data !== null &&
    String((data as { statusCode?: unknown }).statusCode) === '404'
  )
}

/**
 * PostgREST answering that a column the query names is not there — a migration
 * the code reads is not applied yet. Undefined column (42703), or the schema
 * cache without it (PGRST204).
 */
const MISSING_COLUMN_CODES: readonly string[] = ['42703', 'PGRST204']

export function isMissingColumn(err: unknown): boolean {
  if (!(err instanceof FetchError)) return false
  const data: unknown = err.data
  return (
    typeof data === 'object' &&
    data !== null &&
    MISSING_COLUMN_CODES.includes(String((data as { code?: unknown }).code))
  )
}

/**
 * PostgREST answering that a function the call names is not there — a migration the code calls is not applied yet.
 * Not in the schema cache (PGRST202), or undefined function (42883).
 */
const MISSING_FUNCTION_CODES: readonly string[] = ['PGRST202', '42883']

export function isMissingFunction(err: unknown): boolean {
  if (!(err instanceof FetchError)) return false
  const data: unknown = err.data
  return (
    typeof data === 'object' &&
    data !== null &&
    MISSING_FUNCTION_CODES.includes(String((data as { code?: unknown }).code))
  )
}

/**
 * What a function of the database raised on purpose (`raise exception … using errcode`): its SQLSTATE and its own
 * words, which the functions write to be shown. Null for anything else — an outage, a bad request, a body that is
 * not a PostgREST error — which is never a refusal to put in the user's mouth.
 */
export function databaseRefusal(err: unknown): { code: string; message: string } | null {
  if (!(err instanceof FetchError)) return null
  const data: unknown = err.data
  if (typeof data !== 'object' || data === null) return null
  const { code, message } = data as { code?: unknown; message?: unknown }
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : null
}

export async function supabaseRequest(
  event: H3Event,
  api: SupabaseApi,
  path: string,
  request: SupabaseRequest = {},
): Promise<unknown> {
  const config = useRuntimeConfig(event)
  const accessToken = request.accessToken ?? event.context.accessToken
  if (!accessToken) throw apiError('UNAUTHORIZED', 'Tu sesión venció. Inicia sesión de nuevo.')

  try {
    return await $fetch<unknown>(`${api}${path}`, {
      baseURL: config.supabaseUrl,
      method: request.method ?? 'GET',
      query: request.query,
      body: request.body,
      responseType: request.responseType ?? 'json',
      headers: {
        ...request.headers,
        apikey: config.supabaseKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    })
  } catch (err) {
    if (request.tolerate?.(err)) return null

    logger.error('supabase', err)

    const { code } = normalizeError(err)
    const refusal = REFUSALS[code]
    // Anything that is not a clear refusal is treated as "try again later", so
    // the phone keeps the report queued instead of setting it aside.
    throw refusal
      ? apiError(code, refusal)
      : apiError('SERVER_ERROR', 'No pudimos guardar en este momento. Se reintentará.')
  }
}
