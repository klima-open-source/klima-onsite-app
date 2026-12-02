/**
 * Small readers for what an endpoint receives. Each one refuses malformed input
 * with a 400 the phone can show, instead of letting it reach the database.
 */
import type { H3Event } from 'h3'
import type { User } from '~/types/user'
import { z } from 'zod'
import { apiError } from '~~/server/utils/api-error'

/** The signed-in user. Call after `requirePermission`, which is what guarantees one. */
export function requireUser(event: H3Event): User {
  const user = event.context.user
  if (!user) throw apiError('UNAUTHORIZED', 'Tu sesión venció. Inicia sesión de nuevo.')
  return user
}

/** The token of the signed-in user, for a call that has to ask the database as her. Same 401 as `requireUser`. */
export function requireAccessToken(event: H3Event): string {
  const token = event.context.accessToken
  if (!token) throw apiError('UNAUTHORIZED', 'Tu sesión venció. Inicia sesión de nuevo.')
  return token
}

/** A `YYYY-MM-DD` day that exists in the calendar: `2026-13-45` is refused, not a 500 later on. */
export const CalendarDateSchema = z.iso.date('Fecha inválida.')

/** A `YYYY-MM` month of the calendar: `2026-13` is refused. */
export const CalendarMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido.')

/** The `:id` of the route, as a UUID — it goes into a database filter next. */
export function requireIdParam(event: H3Event): string {
  const parsed = z.guid('Identificador inválido.').safeParse(getRouterParam(event, 'id'))
  if (!parsed.success) throw apiError('BAD_REQUEST', 'Identificador inválido.')
  return parsed.data
}

/** Parses with `schema` or answers 400 with the first problem, in the schema's own words. */
export function parseOrRefuse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    throw apiError('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Datos inválidos.')
  }
  return parsed.data
}

/**
 * Refuses anything but a JSON body. A form on another site can post
 * `application/x-www-form-urlencoded` to this app without the browser asking
 * anyone — enough to sign a phone into the attacker's account, after which the
 * resident's queued reports would go out in that account's name. JSON cannot
 * be sent cross-site without the browser's permission check.
 */
export function requireJson(event: H3Event): void {
  const type = getRequestHeader(event, 'content-type') ?? ''
  if (!type.toLowerCase().startsWith('application/json')) {
    throw apiError('BAD_REQUEST', 'Solicitud inválida.')
  }
}
