/**
 * Posting to Discord, and the only file that knows how.
 *
 * Messages go out through Discord's own API as the company bot (Edubot), using
 * its bot token. A project's thread is addressed by its id, exactly like a
 * channel. The token is a secret — whoever holds it can act as the bot — so it
 * lives in server-only config and never reaches the browser.
 */
import type { H3Event } from 'h3'
import { createHash } from 'node:crypto'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { apiError } from '~~/server/utils/api-error'

/** Discord's own limit on files per message. */
export const MAX_FILES_PER_MESSAGE = 10

/**
 * How long one post may take, its files included. Ten files of at most 4 MB go
 * up in seconds; this only stops a Discord that does not answer, so the
 * publish ends as "try again later" well inside the server's 300 s
 * (`nuxt.config.ts`) instead of being cut off by Vercel between the post and
 * recording it. A post that did go through before the time ran out is not
 * posted twice on the retry: see `messageNonce`.
 */
const DISCORD_TIMEOUT_MS = 30_000

// Content is read leniently: only the day's message compares it, and a body
// without it just means that message is edited once more.
const MessageSchema = z.object({ id: z.string(), content: z.string().catch('') })

/**
 * Report text is typed and dictated in the field. Without this, an
 * "@everyone" in a note would ping the whole server.
 */
const NO_MENTIONS = { parse: [] }

export interface DiscordFile {
  filename: string
  data: Blob
}

/** A message as Discord holds it: a post retried with its nonce gets back the first one, as it is now. */
interface DiscordMessage {
  id: string
  content: string
}

/** How an edit went. */
export enum DiscordEdit {
  EDITED = 'edited',
  /** Discord no longer has it: someone deleted it, or it is not in that thread. */
  GONE = 'gone',
  /**
   * It is there but cannot be edited: the thread is archived (only a new
   * message brings it back), or the message is not the bot's.
   */
  UNEDITABLE = 'uneditable',
}

/** Discord's own error code for an edit in an archived thread. */
const THREAD_ARCHIVED = 50083

/** Discord's own error codes for a post the bot can never make in a thread. */
enum NoPostingThere {
  MISSING_ACCESS = 50001,
  MISSING_PERMISSIONS = 50013,
  UNKNOWN_CHANNEL = 10003,
}

/**
 * The HTTP status Discord answers each of them with. A 403 or a 404 without one
 * of these codes — from something in front of Discord, or worded otherwise —
 * is not one: it is tried again, like an outage.
 */
const NO_POSTING_STATUS: Record<NoPostingThere, number> = {
  [NoPostingThere.MISSING_ACCESS]: 403,
  [NoPostingThere.MISSING_PERMISSIONS]: 403,
  [NoPostingThere.UNKNOWN_CHANNEL]: 404,
}

/** What Discord said to a post the bot cannot make in that thread. */
export interface ThreadRefusal {
  /** The HTTP status: 403 or 404. */
  status: number
  /** Discord's own error code: Missing Access, Missing Permissions or Unknown Channel. */
  code: NoPostingThere
}

function isNoPostingThere(code: number | null): code is NoPostingThere {
  return code !== null && Object.values(NoPostingThere).includes(code)
}

/** The `code` in the body of a Discord refusal, when there is one. */
const DiscordErrorSchema = z.object({ code: z.number() })

export function isDiscordConfigured(event: H3Event): boolean {
  return useRuntimeConfig(event).discordBotToken !== ''
}

/**
 * Discord drops a second message with the same nonce from the same bot for a
 * few minutes and returns the first one instead. That covers the retry after a
 * timeout — the phone gave up waiting while the post had actually gone through.
 * Discord accepts at most 25 characters, so the key is hashed down to that.
 */
export function messageNonce(key: string): string {
  return createHash('sha256').update(key).digest('base64url').slice(0, 25)
}

/**
 * Always "try again later", whatever Discord said: the report is already safe
 * in the database. What Discord said stays underneath, for `threadRefusal`.
 */
function notPublished(err: unknown) {
  logger.error('discord', err)
  return apiError(
    'SERVER_ERROR',
    'El reporte se guardó, pero aún no se pudo publicar en Discord.',
    err,
  )
}

/**
 * Posts one message — text, files or both — to a thread, and returns it as
 * Discord holds it. At most `MAX_FILES_PER_MESSAGE` files: the caller splits
 * larger sets.
 */
export async function postToThread(
  event: H3Event,
  threadId: string,
  content: string,
  files: DiscordFile[],
  /** Same key, same message: see `messageNonce`. */
  idempotencyKey: string,
): Promise<DiscordMessage> {
  const config = useRuntimeConfig(event)

  const form = new FormData()
  form.append(
    'payload_json',
    JSON.stringify({
      content,
      nonce: messageNonce(idempotencyKey),
      enforce_nonce: true,
      allowed_mentions: NO_MENTIONS,
      attachments: files.map((file, index) => ({ id: index, filename: file.filename })),
    }),
  )
  files.forEach((file, index) => form.append(`files[${index}]`, file.data, file.filename))

  try {
    const response = await $fetch<unknown>(`/channels/${threadId}/messages`, {
      baseURL: config.discordApiUrl,
      method: 'POST',
      headers: { Authorization: `Bot ${config.discordBotToken}` },
      body: form,
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    })
    return MessageSchema.parse(response)
  } catch (err) {
    // Rate limit, outage, no answer in time, or a thread the bot cannot reach
    // yet: the phone must keep the report queued for posting rather than set it
    // aside as refused.
    throw notPublished(err)
  }
}

/**
 * Whether a failed post — what `postToThread` threw — means the bot cannot post
 * in that thread at all: Discord said so, with its status and one of its codes
 * for it (`NoPostingThere`). What it said, then; null for anything else — a
 * rate limit, an outage, no answer in time, a bare 403 — which is tried again.
 * Edits never give one: a message gone or not the bot's has its own answer
 * (`DiscordEdit`).
 */
export function threadRefusal(err: unknown): ThreadRefusal | null {
  const cause = err instanceof Error ? err.cause : undefined
  if (!(cause instanceof FetchError)) return null
  if ((cause.options?.method ?? '').toUpperCase() !== 'POST') return null
  const status = cause.response?.status
  const code = discordErrorCode(cause)
  if (!isNoPostingThere(code) || status !== NO_POSTING_STATUS[code]) return null
  return { status, code }
}

/** Discord answers 404 for a message it no longer has, or one outside the thread asked. */
function isGone(err: unknown): boolean {
  return normalizeError(err).code === 'NOT_FOUND'
}

/** Discord's error code from a refused request's body; null when the body says none. */
function discordErrorCode(err: unknown): number | null {
  if (typeof err !== 'object' || err === null || !('data' in err)) return null
  const body = DiscordErrorSchema.safeParse(err.data)
  return body.success ? body.data.code : null
}

/** 400 with "thread is archived", or 403: a message that is not the bot's to edit. */
function isUneditable(err: unknown): boolean {
  const { code } = normalizeError(err)
  if (code === 'FORBIDDEN') return true
  return code === 'BAD_REQUEST' && discordErrorCode(err) === THREAD_ARCHIVED
}

/** Rewrites a message the bot posted. Nothing is attached to the day's message, so only its text changes. */
export async function editMessage(
  event: H3Event,
  threadId: string,
  messageId: string,
  content: string,
): Promise<DiscordEdit> {
  const config = useRuntimeConfig(event)

  try {
    await $fetch<unknown>(`/channels/${threadId}/messages/${messageId}`, {
      baseURL: config.discordApiUrl,
      method: 'PATCH',
      headers: { Authorization: `Bot ${config.discordBotToken}` },
      body: { content, allowed_mentions: NO_MENTIONS },
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    })
    return DiscordEdit.EDITED
  } catch (err) {
    if (isGone(err)) return DiscordEdit.GONE
    if (isUneditable(err)) return DiscordEdit.UNEDITABLE
    throw notPublished(err)
  }
}

/**
 * Removes a message the bot posted: the second "day message" of a publish that
 * lost the race to post the first. Best effort — a leftover is untidy, not a
 * lost report — so it never fails the publish it is cleaning up after.
 */
export async function deleteMessage(
  event: H3Event,
  threadId: string,
  messageId: string,
): Promise<void> {
  const config = useRuntimeConfig(event)

  try {
    await $fetch<unknown>(`/channels/${threadId}/messages/${messageId}`, {
      baseURL: config.discordApiUrl,
      method: 'DELETE',
      headers: { Authorization: `Bot ${config.discordBotToken}` },
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    })
  } catch (err) {
    if (!isGone(err)) logger.error('discord', err)
  }
}
