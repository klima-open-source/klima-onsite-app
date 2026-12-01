/**
 * The auth API contract, and the only file in the app that knows it.
 *
 * Authentication is Supabase Auth, spoken to over its REST interface. Everything
 * its shape touches lives here: the endpoint paths, the types the wire actually
 * carries (`External*`), and the two functions that translate them into the
 * app's own `User` and `Session`. Nothing outside this file — no endpoint, no
 * middleware, and certainly nothing in `app/` — ever sees an `access_token` or a
 * raw Supabase field.
 *
 * The browser never talks to Supabase: it calls this app (`/api/auth/*`) so the
 * tokens can live in httpOnly cookies, and this app calls Supabase.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type { SignInRequest } from '~/features/auth/types'
import type { User, UserRole } from '~/types/user'
import type { Session } from '~~/server/utils/session'
import { normalizeError } from '~/core/errors'

// ─── The contract ────────────────────────────────────────────────────────────

const AUTH_ENDPOINTS = {
  token: '/auth/v1/token',
  me: '/auth/v1/user',
  recover: '/auth/v1/recover',
  logout: '/auth/v1/logout',
} as const

enum GrantType {
  PASSWORD = 'password',
  REFRESH = 'refresh_token',
}

/**
 * The user as Supabase sends it. The role is read from `app_metadata`, which
 * only the service role can write: `user_metadata` is editable by the user
 * themselves, so a role stored there would be a role anyone could give
 * themselves.
 */
interface ExternalUser {
  id: string
  email?: string | null
  /** Written only by an admin: the role, and the name shown in reports. */
  app_metadata?: {
    role?: string | null
    name?: string | null
    /** Written only by an admin: this person may use the native report. */
    native_report?: unknown
    /** Written only by an admin: this person is in the audit group. */
    auditor?: unknown
  } | null
  user_metadata?: {
    name?: string | null
    full_name?: string | null
    avatar_url?: string | null
  } | null
  created_at: string
  updated_at?: string | null
}

interface ExternalTokens {
  access_token: string
  refresh_token: string
  expires_in?: number
}

interface ExternalSignInResponse extends ExternalTokens {
  user: ExternalUser
}

// ─── The mapping ─────────────────────────────────────────────────────────────

export function toUser(external: ExternalUser): User {
  return {
    id: external.id,
    email: external.email ?? '',
    name:
      external.app_metadata?.name ??
      external.user_metadata?.name ??
      external.user_metadata?.full_name ??
      null,
    // Deliberately NOT validated against UserRole. An unrecognised role — or no
    // role at all, which is how every new account starts — has to reach the app
    // verbatim: ROLE_PERMISSIONS has no entry for it, so it holds nothing and is
    // denied. Coercing it to a default would silently grant whatever that
    // default happens to hold — the one mapping mistake here that is a security
    // incident rather than a bug.
    role: (external.app_metadata?.role ?? '') as UserRole,
    avatar: external.user_metadata?.avatar_url ?? null,
    created_at: external.created_at,
    updated_at: external.updated_at ?? external.created_at,
    // Only a literal `true` counts, and only from `app_metadata` (the user
    // cannot write it): the pilot is something an admin turns on, never a
    // default and never a guess.
    ...(external.app_metadata?.native_report === true ? { nativeReport: true } : {}),
    // The same rule for the audit group: a literal `true`, from `app_metadata` only.
    ...(external.app_metadata?.auditor === true ? { auditor: true } : {}),
  }
}

/** Drops everything that is not a token: the session is two strings, nothing else. */
export function toSession(external: ExternalTokens): Session {
  return {
    accessToken: external.access_token,
    refreshToken: external.refresh_token,
  }
}

// ─── The calls ───────────────────────────────────────────────────────────────

export interface SignInResult {
  user: User
  session: Session
}

/** Supabase wants the project's publishable key on every call, signed in or not. */
function supabase(event: H3Event) {
  const config = useRuntimeConfig(event)
  return { baseURL: config.supabaseUrl, headers: { apikey: config.supabaseKey } }
}

async function requestTokens(
  event: H3Event,
  grant: GrantType,
  body: Record<string, string>,
): Promise<SignInResult> {
  const { baseURL, headers } = supabase(event)
  const response = await $fetch<ExternalSignInResponse>(AUTH_ENDPOINTS.token, {
    baseURL,
    headers,
    method: 'POST',
    query: { grant_type: grant },
    body,
  })

  return { user: toUser(response.user), session: toSession(response) }
}

export function signIn(event: H3Event, credentials: SignInRequest): Promise<SignInResult> {
  return requestTokens(event, GrantType.PASSWORD, {
    email: credentials.email,
    password: credentials.password,
  })
}

/**
 * Trades the refresh token for a new pair. Supabase access tokens last about an
 * hour and a resident's phone can sit in a pocket all day, so without this the
 * first report after lunch would bounce them to the login screen.
 */
export function refreshSession(event: H3Event, refreshToken: string): Promise<SignInResult> {
  return requestTokens(event, GrantType.REFRESH, { refresh_token: refreshToken })
}

/** Supabase's "this refresh token is no good" (400/401/403), as opposed to "I am down". */
const REFRESH_REJECTED: readonly ErrorCode[] = ['UNAUTHORIZED', 'FORBIDDEN', 'BAD_REQUEST']

export function isRejectedRefresh(err: unknown): boolean {
  return REFRESH_REJECTED.includes(normalizeError(err).code)
}

/**
 * Emails the person a link to choose a password. This is both "I forgot it"
 * and how a new resident gets in the first time: accounts are created without
 * a password, and the link is their invitation.
 *
 * `redirectTo` is where the link lands, and Supabase only honours it when the
 * URL is in the project's allow-list (Authentication → URL Configuration).
 */
export async function requestPasswordReset(
  event: H3Event,
  email: string,
  redirectTo: string,
): Promise<void> {
  const { baseURL, headers } = supabase(event)
  await $fetch(AUTH_ENDPOINTS.recover, {
    baseURL,
    headers,
    method: 'POST',
    query: { redirect_to: redirectTo },
    body: { email },
  })
}

/**
 * Revokes this one session, so its refresh token stops working. `local` leaves
 * the account's other sessions alone: the default would sign out every device.
 */
export async function revokeSession(event: H3Event, accessToken: string): Promise<void> {
  const { baseURL, headers } = supabase(event)
  await $fetch(AUTH_ENDPOINTS.logout, {
    baseURL,
    headers: { ...headers, Authorization: `Bearer ${accessToken}` },
    method: 'POST',
    query: { scope: 'local' },
  })
}

/** Sets the password of whoever the access token belongs to, and says who that is. */
export async function setPassword(
  event: H3Event,
  accessToken: string,
  password: string,
): Promise<User> {
  const { baseURL, headers } = supabase(event)
  const response = await $fetch<ExternalUser>(AUTH_ENDPOINTS.me, {
    baseURL,
    headers: { ...headers, Authorization: `Bearer ${accessToken}` },
    method: 'PUT',
    body: { password },
  })

  return toUser(response)
}

/**
 * Not wired to Supabase. The template's Google flow exchanges the code against
 * its own auth API; Supabase's OAuth is a different exchange, and nobody has
 * asked for it yet. The flag that shows the button (`authGoogleEnabled`) is off
 * by default — see docs/adr/0001-stack.md.
 */
export function signInWithGoogle(_event: H3Event, _code: string): Promise<SignInResult> {
  throw createError({ statusCode: 501, statusMessage: 'Google sign-in is not available.' })
}

/**
 * Asks Supabase who this token belongs to. This is both the session check and
 * how the app learns the user's current role: verifying the JWT locally would
 * need its signing key and would still trust a role frozen at issue time.
 */
export async function fetchMe(event: H3Event, accessToken: string): Promise<User> {
  const { baseURL, headers } = supabase(event)
  const response = await $fetch<ExternalUser>(AUTH_ENDPOINTS.me, {
    baseURL,
    headers: { ...headers, Authorization: `Bearer ${accessToken}` },
  })

  return toUser(response)
}
