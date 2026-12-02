import type { H3Event } from 'h3'
import { describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { hasPermission } from '~/core/permissions'
import { UserRole } from '~/types/user'
import { AppError } from '~/core/errors'
import { FetchError } from 'ofetch'
import {
  isRejectedRefresh,
  readSignUpFailure,
  revokeSession,
  signUpAnonymous,
  SignUpFailure,
  toSession,
  toUser,
} from './auth-api'

// The seam between Supabase's shape and the app's. These assertions are what
// tells you the contract still holds — and the role cases are the ones whose
// failure is a security incident.

const WIRE_USER = {
  id: '7b0c4c1e-3a53-4a0b-9d6e-0d9d3c1a2b3c',
  email: 'residente@example.com',
  app_metadata: { role: 'residente', provider: 'email' },
  user_metadata: { name: 'Residente Civil', avatar_url: 'https://cdn.test/a.png' },
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-02-01T00:00:00.000Z',
}

describe('toUser', () => {
  it("maps the wire shape onto the app's User", () => {
    expect(toUser(WIRE_USER)).toEqual({
      id: '7b0c4c1e-3a53-4a0b-9d6e-0d9d3c1a2b3c',
      email: 'residente@example.com',
      name: 'Residente Civil',
      role: UserRole.RESIDENT,
      avatar: 'https://cdn.test/a.png',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-02-01T00:00:00.000Z',
    })
  })

  it('normalizes absent name and avatar to null', () => {
    const user = toUser({ ...WIRE_USER, user_metadata: {} })

    expect(user.name).toBeNull()
    expect(user.avatar).toBeNull()
  })

  it('never takes the role from metadata the user can edit', () => {
    // `user_metadata` is writable by the account's own owner. A role read from
    // there is a role anyone can give themselves from the browser console.
    const user = toUser({
      ...WIRE_USER,
      app_metadata: {},
      user_metadata: { role: 'admin' } as Record<string, string>,
    })

    expect(user.role).toBe('')
    expect(hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create')).toBe(false)
  })

  it('leaves a brand-new account, which has no role yet, with no access', () => {
    const user = toUser({ ...WIRE_USER, app_metadata: null })

    expect(hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create')).toBe(false)
  })

  it('keeps a role the app has never heard of, so the guard can refuse it', () => {
    // The mapping must not coerce an unknown role to a default: that would
    // silently grant whatever the default holds. Passing it through verbatim is
    // what makes deny-by-default work — ROLE_PERMISSIONS has no entry for it.
    const user = toUser({ ...WIRE_USER, app_metadata: { role: 'superuser' } })

    expect(user.role).toBe('superuser')
    expect(hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create')).toBe(false)
  })
})

describe('toSession', () => {
  it('keeps the token pair and nothing else', () => {
    // Whatever else Supabase sends alongside the tokens stays out of the
    // cookies — and out of the payload the browser receives.
    const session = toSession({
      access_token: 'access-abc',
      refresh_token: 'refresh-xyz',
      expires_in: 3600,
    })

    expect(session).toEqual({ accessToken: 'access-abc', refreshToken: 'refresh-xyz' })
  })
})

describe('revokeSession', () => {
  it("revokes only the given session, with that session's own token", async () => {
    const fetcher = vi.fn(async () => undefined)
    vi.stubGlobal('$fetch', fetcher)

    await revokeSession({} as H3Event, 'access-abc')

    expect(fetcher).toHaveBeenCalledWith(
      '/auth/v1/logout',
      expect.objectContaining({
        method: 'POST',
        query: { scope: 'local' },
        headers: expect.objectContaining({ Authorization: 'Bearer access-abc' }),
      }),
    )
  })
})

describe('toUser native_report', () => {
  it('toUser reads native_report only when it is true', () => {
    const wire = (value: unknown) => ({
      ...WIRE_USER,
      app_metadata: { role: 'residente', native_report: value },
    })

    expect(toUser(wire(true)).nativeReport).toBe(true)
    // Anything else is off: a string "true" or a 1 is not an admin's decision.
    for (const value of [false, 'true', 1, null, undefined]) {
      expect(toUser(wire(value)).nativeReport).toBeUndefined()
    }
    expect(toUser(WIRE_USER).nativeReport).toBeUndefined()
  })

  it('never takes the pilot flag from metadata the user can edit', () => {
    // The user may write anything into `user_metadata`; the field is not part of
    // its wire type, so it is built apart from the literal.
    const editable = { name: 'Residente Civil', native_report: true }
    const user = toUser({
      ...WIRE_USER,
      app_metadata: { role: 'residente' },
      user_metadata: editable,
    })

    expect(user.nativeReport).toBeUndefined()
  })
})

describe('toUser auditor', () => {
  const wire = (value: unknown) => ({
    ...WIRE_USER,
    app_metadata: { role: 'calidad', auditor: value },
  })

  it('auditor is true only when app_metadata says exactly true', () => {
    expect(toUser(wire(true)).auditor).toBe(true)
    for (const value of [false, 'true', 1, null, undefined, {}]) {
      expect(toUser(wire(value)).auditor).toBeUndefined()
    }
    expect(toUser(WIRE_USER).auditor).toBeUndefined()
  })

  it('never takes the flag from metadata the user can edit', () => {
    const user = toUser({
      ...WIRE_USER,
      app_metadata: { role: 'calidad' },
      user_metadata: { auditor: true } as Record<string, unknown>,
    })

    expect(user.auditor).toBeUndefined()
  })
})

describe('isRejectedRefresh', () => {
  it('is true for the answers that mean the refresh token is no good', () => {
    expect(isRejectedRefresh(new AppError('BAD_REQUEST', 'Invalid Refresh Token'))).toBe(true)
    expect(isRejectedRefresh(new AppError('UNAUTHORIZED', 'x'))).toBe(true)
    expect(isRejectedRefresh(new AppError('FORBIDDEN', 'x'))).toBe(true)
  })

  it('is false for an outage', () => {
    expect(isRejectedRefresh(new AppError('NETWORK', 'x'))).toBe(false)
    expect(isRejectedRefresh(new AppError('SERVER_ERROR', 'x'))).toBe(false)
    expect(isRejectedRefresh(new Error('boom'))).toBe(false)
  })
})

describe('signUpAnonymous', () => {
  // The wire shape of `POST /auth/v1/signup` with no email and no password: the same token pair a password sign-in
  // answers, and a user flagged `is_anonymous` whose `app_metadata` carries no role. Read from the client library
  // (`signInAnonymously`): body `{ data: {}, gotrue_meta_security: { captcha_token } }`.
  const ANONYMOUS_RESPONSE = {
    access_token: 'access-anon',
    refresh_token: 'refresh-anon',
    expires_in: 3600,
    user: {
      id: '5d1f0f0e-0c1b-4f0e-8d84-0e3a7b9a1c11',
      email: '',
      is_anonymous: true,
      app_metadata: { provider: 'anonymous', providers: ['anonymous'] },
      user_metadata: {},
      created_at: '2026-12-03T10:00:00.000Z',
    },
  }

  it('creates the account without credentials and maps it with no role', async () => {
    const fetcher = vi.fn(async () => ANONYMOUS_RESPONSE)
    vi.stubGlobal('$fetch', fetcher)

    const { user, session } = await signUpAnonymous({} as H3Event)

    expect(fetcher).toHaveBeenCalledWith(
      '/auth/v1/signup',
      expect.objectContaining({
        method: 'POST',
        baseURL: 'https://supabase.test',
        headers: { apikey: 'publishable-test-key' },
        body: { data: {} },
      }),
    )
    expect(session).toEqual({ accessToken: 'access-anon', refreshToken: 'refresh-anon' })
    expect(user.role).toBe('')
    expect(user.id).toBe(ANONYMOUS_RESPONSE.user.id)
  })

  it('passes the CAPTCHA token through to the auth API when there is one', async () => {
    const fetcher = vi.fn(async () => ANONYMOUS_RESPONSE)
    vi.stubGlobal('$fetch', fetcher)

    await signUpAnonymous({} as H3Event, 'captcha-solved')

    expect(fetcher).toHaveBeenCalledWith(
      '/auth/v1/signup',
      expect.objectContaining({
        body: { data: {}, gotrue_meta_security: { captcha_token: 'captcha-solved' } },
      }),
    )
  })

  it('never takes a role from what the account says about itself', async () => {
    vi.stubGlobal(
      '$fetch',
      vi.fn(async () => ({
        ...ANONYMOUS_RESPONSE,
        user: { ...ANONYMOUS_RESPONSE.user, user_metadata: { role: 'admin' } },
      })),
    )

    const { user } = await signUpAnonymous({} as H3Event)

    expect(user.role).toBe('')
  })

  it('refuses a response that is not a token pair, so a half session never reaches the phone', async () => {
    // Confirmation-pending sign-ups answer a user with no tokens.
    vi.stubGlobal(
      '$fetch',
      vi.fn(async () => ({ user: ANONYMOUS_RESPONSE.user })),
    )

    await expect(signUpAnonymous({} as H3Event)).rejects.toThrow()
  })
})

describe('signUpAnonymous and the caller', () => {
  it('never forwards anything of the phone that asked: the auth API sees this server and only its public key', async () => {
    const fetcher = vi.fn(async (_path: string, _options: { headers: object }) => ({
      access_token: 'a',
      refresh_token: 'r',
      user: { id: 'u', created_at: '2026-12-03T10:00:00.000Z', app_metadata: {} },
    }))
    vi.stubGlobal('$fetch', fetcher)
    const event = {
      headers: { 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '203.0.113.9' },
      context: { clientAddress: '203.0.113.9' },
    } as unknown as H3Event

    await signUpAnonymous(event, 'captcha')

    expect(fetcher.mock.calls[0]?.[1].headers).toEqual({ apikey: 'publishable-test-key' })
  })
})

describe('readSignUpFailure', () => {
  // What the auth API says when an anonymous sign-up is refused: the `error_code` of its body, the status, and
  // for a limit a `Retry-After`. The route needs to tell a CAPTCHA that failed, a limit and a switch that is off
  // from an outage, and this file is the only one that knows how each looks on the wire.
  function failure(status: number | null, data?: unknown, headers: Record<string, string> = {}) {
    const error = new FetchError('[POST] "https://supabase.test/auth/v1/signup": failed')
    if (status !== null) {
      error.response = { status, headers: new Headers(headers) } as Response
      error.data = data
    }
    return error
  }

  it.each([
    [400, { code: 400, error_code: 'captcha_failed', msg: 'captcha verification process failed' }],
    [400, { code: 400, msg: 'captcha protection: request disallowed (invalid-input-response)' }],
  ])('a CAPTCHA that failed (%i)', (status, body) => {
    expect(readSignUpFailure(failure(status, body))).toEqual({
      kind: SignUpFailure.CAPTCHA,
      retryAfterSeconds: null,
    })
  })

  it('a limit, with the Retry-After it sends, clamped, and a minute when it sends none', () => {
    const limited = {
      code: 429,
      error_code: 'over_request_rate_limit',
      msg: 'Request rate limit reached',
    }

    expect(readSignUpFailure(failure(429, limited, { 'retry-after': '120' }))).toEqual({
      kind: SignUpFailure.RATE_LIMITED,
      retryAfterSeconds: 120,
    })
    expect(readSignUpFailure(failure(429, limited)).retryAfterSeconds).toBe(60)
    expect(
      readSignUpFailure(failure(429, limited, { 'retry-after': '999999' })).retryAfterSeconds,
    ).toBe(3600)
    expect(
      readSignUpFailure(failure(429, limited, { 'retry-after': 'mañana' })).retryAfterSeconds,
    ).toBe(60)
    expect(readSignUpFailure(failure(429, limited, { 'retry-after': '0' })).retryAfterSeconds).toBe(
      1,
    )
    expect(readSignUpFailure(failure(400, { error_code: 'over_request_rate_limit' })).kind).toBe(
      SignUpFailure.RATE_LIMITED,
    )
  })

  it('anonymous sign-ins turned off in the project', () => {
    for (const code of ['anonymous_provider_disabled', 'signup_disabled']) {
      expect(readSignUpFailure(failure(422, { code: 422, error_code: code, msg: 'x' }))).toEqual({
        kind: SignUpFailure.DISABLED,
        retryAfterSeconds: null,
      })
    }
  })

  it('anything else, and no answer at all, is an outage', () => {
    for (const error of [
      failure(500, { msg: 'down' }),
      failure(502),
      failure(null),
      new Error('boom'),
      failure(422, 'texto'),
    ]) {
      expect(readSignUpFailure(error)).toEqual({
        kind: SignUpFailure.UNAVAILABLE,
        retryAfterSeconds: null,
      })
    }
  })
})
