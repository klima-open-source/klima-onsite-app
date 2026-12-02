import type { H3Event } from 'h3'
import { isError } from 'h3'
import { inspect } from 'node:util'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import { AccountStatus } from '~/features/people/types'
import { isRejectedRefresh } from '~~/server/utils/auth-api'
import { UserRole } from '~/types/user'
import { nativeClientConfig } from '~~/server/utils/native-client'
import login from './login.post'
import logout from './logout.post'
import refresh from './refresh.post'

// The three doors of a client that keeps no cookies. Supabase is a stand-in;
// what each route answers, and what it must never do (set a cookie, echo a
// token it was not asked for, take an outage for a bad password), are real.

const authApi = vi.hoisted(() => ({
  signIn: vi.fn(),
  refreshSession: vi.fn(),
  revokeSession: vi.fn(),
}))
vi.mock('~~/server/utils/auth-api', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/auth-api')>()),
  ...authApi,
}))

// What the database adds to a session (the role of an approved person and where the account stands) is the
// repository's own test; here it is a stand-in that gives the user back as she is and an account that is active.
const account = vi.hoisted(() => ({
  withAccountRole: vi.fn(),
  loadAccountStatus: vi.fn(),
}))
vi.mock('~~/server/utils/account-repository', () => account)

const sessionCookies = vi.hoisted(() => ({
  setAuthSession: vi.fn(),
  clearAuthSession: vi.fn(),
}))
vi.mock('~~/server/utils/session', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/session')>()),
  ...sessionCookies,
}))

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

let body: unknown = null
let headers: Record<string, string> = {}
let status = 200
let responseHeaders: Record<string, string> = {}
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseStatus', (_event: unknown, code: number) => {
  status = code
})
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  responseHeaders[name.toLowerCase()] = value
})

/** What ofetch really throws: a FetchError whose message carries the request, as Supabase's answers do. */
function fetchError(
  httpStatus: number | null,
  url = 'https://supabase.test/auth/v1/token?grant_type=refresh_token',
) {
  const error = new FetchError(
    httpStatus === null
      ? `[POST] "${url}": <no response> fetch failed`
      : `[POST] "${url}": ${httpStatus} Error`,
  )
  if (httpStatus !== null) {
    error.response = { status: httpStatus } as Response
    error.data = { code: httpStatus, msg: 'Invalid Refresh Token' }
  }
  return error
}

const JSON_HEADERS = { 'content-type': 'application/json' }
const TOKENS = { accessToken: 'access-new', refreshToken: 'refresh-new' }

function resident(nativeReport?: boolean) {
  return {
    id: '1',
    email: 'residente@example.com',
    name: 'Residente',
    role: UserRole.RESIDENT,
    avatar: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...(nativeReport ? { nativeReport } : {}),
  }
}

async function call(handler: (event: H3Event) => unknown) {
  status = 200
  try {
    const result = await handler({ context: {} } as H3Event)
    return { status, result }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown }
  }
}

beforeEach(() => {
  for (const mock of [
    ...Object.values(authApi),
    ...Object.values(sessionCookies),
    ...Object.values(account),
    logged.error,
  ]) {
    mock.mockReset()
  }
  account.withAccountRole.mockImplementation(async (_event, user) => user)
  account.loadAccountStatus.mockResolvedValue(AccountStatus.ACTIVE)
  body = null
  headers = { ...JSON_HEADERS }
  responseHeaders = {}
})

describe('POST /api/auth/native/login', () => {
  it('login returns the user, both tokens and the client config', async () => {
    authApi.signIn.mockResolvedValue({ user: resident(true), session: TOKENS })
    body = { email: 'residente@example.com', password: 'secreto-1' }

    const { status: code, result } = await call(login)

    expect(code).toBe(200)
    expect(result).toEqual({
      user: resident(true),
      session: TOKENS,
      client: { reportScreen: true, minVersion: null, account: AccountStatus.ACTIVE },
    })
    expect(authApi.signIn.mock.calls[0]?.[1]).toEqual(body)
    // A native client has no cookies: nothing may try to set any, and the
    // answer carries tokens, so no cache may keep it.
    expect(sessionCookies.setAuthSession).not.toHaveBeenCalled()
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('a wrong password answers 401 with the usual message', async () => {
    authApi.signIn.mockRejectedValue(new AppError('BAD_REQUEST', 'Invalid login credentials'))
    body = { email: 'residente@example.com', password: 'mala' }

    const { status: code, result } = await call(login)

    expect(code).toBe(401)
    expect(result).toEqual({ status: 'UNAUTHORIZED', message: 'Correo o contraseña incorrectos.' })
    expect(JSON.stringify(result)).not.toContain('mala')
  })

  it('login answers 401 for a Supabase refusal of any of 400, 401, 403 and 422', async () => {
    body = { email: 'residente@example.com', password: 'mala' }
    for (const refused of [400, 401, 403, 422]) {
      authApi.signIn.mockRejectedValueOnce(fetchError(refused))
      const { status: code, result } = await call(login)
      expect(code).toBe(401)
      expect(result).toEqual({
        status: 'UNAUTHORIZED',
        message: 'Correo o contraseña incorrectos.',
      })
    }
  })

  it('login during a Supabase outage answers 503, never "wrong password"', async () => {
    body = { email: 'residente@example.com', password: 'secreto-1' }
    for (const down of [fetchError(null), fetchError(429), fetchError(500), fetchError(502)]) {
      authApi.signIn.mockRejectedValueOnce(down)
      const { status: code, result } = await call(login)
      expect(code).toBe(503)
      expect(result).toEqual({
        status: 'NETWORK',
        message: 'No hay conexión con el servidor. Intenta otra vez.',
      })
    }
    expect(logged.error).toHaveBeenCalledTimes(4)
  })

  it('answers 400 with the schema message when the body is not a login', async () => {
    body = { email: 'no-es-correo', password: 'x' }

    const { status: code, result } = await call(login)

    expect(code).toBe(400)
    expect(result).toEqual({ status: 'BAD_REQUEST', message: 'Escribe un correo válido.' })
    expect(authApi.signIn).not.toHaveBeenCalled()
  })

  it('login refuses a body that is not JSON', async () => {
    headers = { 'content-type': 'application/x-www-form-urlencoded' }
    body = { email: 'residente@example.com', password: 'secreto-1' }

    const { status: code } = await call(login)

    expect(code).toBe(400)
    expect(authApi.signIn).not.toHaveBeenCalled()
  })
})

describe('the account the database adds to a session', () => {
  const accountless = { ...resident(), role: '' as UserRole }
  const approved = { ...accountless, role: UserRole.STOREKEEPER }

  it('login and refresh answer the role the database gives and where the account stands', async () => {
    for (const [handler, signIn] of [
      [login, authApi.signIn],
      [refresh, authApi.refreshSession],
    ] as const) {
      signIn.mockResolvedValue({ user: accountless, session: TOKENS })
      account.withAccountRole.mockResolvedValue(approved)
      account.loadAccountStatus.mockResolvedValue(AccountStatus.ACTIVE)
      body = { email: 'a@example.com', password: 'secreto-1', refreshToken: 'refresh-old' }

      const { result } = await call(handler)

      expect(result).toMatchObject({
        user: { role: UserRole.STOREKEEPER },
        client: { account: AccountStatus.ACTIVE },
      })
    }
    // The account's own token is what the database is asked with.
    expect(account.withAccountRole.mock.calls[0]?.[2]).toBe(TOKENS.accessToken)
    expect(account.loadAccountStatus.mock.calls[0]?.[2]).toBe(TOKENS.accessToken)
    // The status is asked of the user the role was filled into.
    expect(account.loadAccountStatus.mock.calls[0]?.[1]).toBe(approved)
  })

  it('an account that cannot be read at all is a connection problem, never a refused session', async () => {
    authApi.refreshSession.mockResolvedValue({ user: accountless, session: TOKENS })
    account.withAccountRole.mockRejectedValue(new AppError('NETWORK', 'down'))
    body = { refreshToken: 'refresh-old' }

    expect((await call(refresh)).status).toBe(503)

    authApi.signIn.mockResolvedValue({ user: accountless, session: TOKENS })
    account.withAccountRole.mockResolvedValue(accountless)
    account.loadAccountStatus.mockRejectedValue(new AppError('NETWORK', 'down'))
    body = { email: 'a@example.com', password: 'secreto-1' }

    expect((await call(login)).status).toBe(503)
  })
})

describe('POST /api/auth/native/refresh', () => {
  it('refresh returns a new pair', async () => {
    authApi.refreshSession.mockResolvedValue({ user: resident(), session: TOKENS })
    body = { refreshToken: 'refresh-old' }

    const { status: code, result } = await call(refresh)

    expect(code).toBe(200)
    expect(result).toEqual({
      user: resident(),
      session: TOKENS,
      client: { reportScreen: false, minVersion: null, account: AccountStatus.ACTIVE },
    })
    expect(authApi.refreshSession.mock.calls[0]?.[1]).toBe('refresh-old')
    expect(sessionCookies.setAuthSession).not.toHaveBeenCalled()
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('a refused refresh answers 401', async () => {
    // Supabase answers a dead refresh token with a 400 (`invalid_grant`).
    authApi.refreshSession.mockRejectedValue(new AppError('BAD_REQUEST', 'Invalid Refresh Token'))
    body = { refreshToken: 'refresh-old' }

    const { status: code, result } = await call(refresh)

    expect(code).toBe(401)
    expect(result).toEqual({
      status: 'UNAUTHORIZED',
      message: 'Tu sesión venció. Inicia sesión de nuevo.',
    })
    expect(JSON.stringify(result)).not.toContain('refresh-old')
  })

  it('refresh during a Supabase outage answers 503, never 401', async () => {
    // A 401 here would sign a resident out of a phone full of reports because
    // the server was briefly down.
    authApi.refreshSession.mockRejectedValue(new AppError('NETWORK', 'Connection refused.'))
    body = { refreshToken: 'refresh-old' }

    const { status: code, result } = await call(refresh)

    expect(code).toBe(503)
    expect(result).toEqual({
      status: 'NETWORK',
      message: 'No pudimos verificar tu sesión. Intenta de nuevo en un momento.',
    })
    expect(logged.error).toHaveBeenCalledOnce()
  })

  it('a real FetchError 400 is a rejected refresh and answers 401', async () => {
    expect(isRejectedRefresh(fetchError(400))).toBe(true)
    authApi.refreshSession.mockRejectedValue(fetchError(400))
    body = { refreshToken: 'refresh-old' }

    expect((await call(refresh)).status).toBe(401)
  })

  it('a real FetchError 429, 500 or without a response is not rejected and answers 503', async () => {
    body = { refreshToken: 'refresh-old' }
    for (const down of [fetchError(429), fetchError(500), fetchError(null)]) {
      expect(isRejectedRefresh(down)).toBe(false)
      authApi.refreshSession.mockRejectedValueOnce(down)
      expect((await call(refresh)).status).toBe(503)
    }
  })

  it('refuses an empty, oversize or missing refresh token before asking Supabase', async () => {
    for (const sent of [{ refreshToken: '' }, { refreshToken: 'a'.repeat(4097) }, {}, null]) {
      body = sent
      expect((await call(refresh)).status).toBe(400)
    }
    expect(authApi.refreshSession).not.toHaveBeenCalled()
  })

  it('refuses a body that is not JSON', async () => {
    headers = {}
    body = { refreshToken: 'refresh-old' }

    expect((await call(refresh)).status).toBe(400)
    expect(authApi.refreshSession).not.toHaveBeenCalled()
  })
})

describe('POST /api/auth/native/logout', () => {
  it('logout revokes only this session and always answers 204', async () => {
    authApi.revokeSession.mockResolvedValue(undefined)
    headers = { authorization: 'Bearer access-abc' }

    expect((await call(logout)).status).toBe(204)

    expect(authApi.revokeSession).toHaveBeenCalledOnce()
    expect(authApi.revokeSession.mock.calls[0]?.[1]).toBe('access-abc')
    expect(sessionCookies.clearAuthSession).not.toHaveBeenCalled()
  })

  it('answers 204 even when Supabase refuses', async () => {
    authApi.revokeSession.mockRejectedValue(new AppError('UNAUTHORIZED', 'jwt expired'))
    headers = { authorization: 'Bearer access-abc' }

    expect((await call(logout)).status).toBe(204)
    expect(logged.error).toHaveBeenCalledOnce()
  })

  it('a real FetchError from the logout call does not carry the token in what is logged', () => {
    // revokeSession sends the token in a header, not in the URL; what ofetch
    // builds the error from is the request line, so it cannot contain it.
    const error = fetchError(401, 'https://supabase.test/auth/v1/logout?scope=local')

    expect(String(error)).not.toContain('access-abc')
    expect(inspect(error)).not.toContain('access-abc')
  })

  it('answers 204 without asking Supabase when there is no usable token', async () => {
    headers = {}
    expect((await call(logout)).status).toBe(204)
    headers = { authorization: 'Basic abc' }
    expect((await call(logout)).status).toBe(204)

    expect(authApi.revokeSession).not.toHaveBeenCalled()
  })
})

describe('nativeClientConfig', () => {
  const config = { nativeReportEnabled: true, nativeMinVersion: '' }
  const event = {} as H3Event

  beforeEach(() => {
    vi.stubGlobal('useRuntimeConfig', () => config)
  })

  it('reportScreen is on only with the global switch and the person’s flag', () => {
    const cases: [boolean, boolean | undefined, boolean][] = [
      [true, true, true],
      [true, false, false],
      [true, undefined, false],
      [false, true, false],
      [false, undefined, false],
    ]
    for (const [global, person, expected] of cases) {
      config.nativeReportEnabled = global
      const user = { ...resident(), nativeReport: person }
      expect(nativeClientConfig(event, user, null).reportScreen).toBe(expected)
    }
  })

  it('an empty switch from the environment is the boolean false, not ""', () => {
    config.nativeReportEnabled = '' as unknown as boolean
    const result = nativeClientConfig(event, { ...resident(), nativeReport: true }, null)

    expect(result.reportScreen).toBe(false)
  })

  it('an unset switch is on for a flagged person; false is off', () => {
    config.nativeReportEnabled = true
    expect(nativeClientConfig(event, { ...resident(), nativeReport: true }, null).reportScreen).toBe(true)
    config.nativeReportEnabled = false
    expect(nativeClientConfig(event, { ...resident(), nativeReport: true }, null).reportScreen).toBe(
      false,
    )
  })

  it('a numeric minimum version from the environment becomes a string', () => {
    config.nativeMinVersion = 2 as unknown as string
    expect(nativeClientConfig(event, resident(), null).minVersion).toBe('2')
  })

  it('minVersion is null when unset', () => {
    config.nativeMinVersion = ''
    expect(nativeClientConfig(event, resident(), null).minVersion).toBeNull()
  })

  it('minVersion is the configured version when set', () => {
    config.nativeMinVersion = '1.4.0'
    expect(nativeClientConfig(event, resident(), null).minVersion).toBe('1.4.0')
  })
})
