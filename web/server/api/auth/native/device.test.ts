import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import { AccountStatus } from '~/features/people/types'
import type { UserRole } from '~/types/user'
import device from './device.post'

// The open door of the app: anyone on the internet may knock. What it must do is as important as what it must not:
// be off unless it is turned on, ask for the CAPTCHA's answer when it says so, pass it through, give back an account
// that can do nothing, set no cookie, log no token and take an outage for an outage.

const authApi = vi.hoisted(() => ({ signUpAnonymous: vi.fn() }))
vi.mock('~~/server/utils/auth-api', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/auth-api')>()),
  ...authApi,
}))

const repository = vi.hoisted(() => ({ loadClaimAvailability: vi.fn() }))
vi.mock('~~/server/utils/people-repository', () => repository)

const sessionCookies = vi.hoisted(() => ({ setAuthSession: vi.fn(), clearAuthSession: vi.fn() }))
vi.mock('~~/server/utils/session', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/session')>()),
  ...sessionCookies,
}))

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

let body: unknown = null
let headers: Record<string, string> = {}
let responseHeaders: Record<string, string> = {}
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  responseHeaders[name.toLowerCase()] = value
})

const BASE_CONFIG = {
  supabaseUrl: 'https://supabase.test',
  supabaseKey: 'publishable-test-key',
  nativeReportEnabled: true,
  nativeMinVersion: '',
  deviceAccountsEnabled: true,
  deviceCaptchaRequired: true,
}

function configure(overrides: Record<string, unknown> = {}) {
  vi.stubGlobal('useRuntimeConfig', () => ({ ...BASE_CONFIG, ...overrides }))
}

const TOKENS = { accessToken: 'access-anon-secret', refreshToken: 'refresh-anon-secret' }
const NEW_ACCOUNT = {
  id: '5d1f0f0e-0c1b-4f0e-8d84-0e3a7b9a1c11',
  email: '',
  name: null,
  role: '' as UserRole,
  avatar: null,
  created_at: '2026-12-03T10:00:00.000Z',
  updated_at: '2026-12-03T10:00:00.000Z',
}

async function call() {
  try {
    const result = await device({ context: {} } as H3Event)
    return { status: 200, result }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown }
  }
}

function fetchError(httpStatus: number | null, data?: unknown, headers: Record<string, string> = {}) {
  const error = new FetchError(
    httpStatus === null
      ? '[POST] "https://supabase.test/auth/v1/signup": <no response> fetch failed'
      : `[POST] "https://supabase.test/auth/v1/signup": ${httpStatus} Error`,
  )
  if (httpStatus !== null) {
    error.response = { status: httpStatus, headers: new Headers(headers) } as Response
    error.data = data
  }
  return error
}

beforeEach(() => {
  authApi.signUpAnonymous.mockReset()
  repository.loadClaimAvailability.mockReset().mockResolvedValue({ claimsOpen: true, consentPublished: true })
  sessionCookies.setAuthSession.mockReset()
  logged.error.mockClear()
  configure()
  body = { captchaToken: 'captcha-solved' }
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
  authApi.signUpAnonymous.mockResolvedValue({ user: NEW_ACCOUNT, session: TOKENS })
})

describe('POST /api/auth/native/device', () => {
  it('device returns a session with an empty role and account sin_reclamar', async () => {
    const { status, result } = await call()

    expect(status).toBe(200)
    expect(result).toEqual({
      user: NEW_ACCOUNT,
      session: TOKENS,
      client: { reportScreen: false, minVersion: null, account: AccountStatus.UNCLAIMED },
    })
  })

  it('device never sets a cookie and answers no-store', async () => {
    await call()

    expect(sessionCookies.setAuthSession).not.toHaveBeenCalled()
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('passes the CAPTCHA token through to the auth API', async () => {
    await call()

    expect(authApi.signUpAnonymous.mock.calls[0]?.[1]).toBe('captcha-solved')
  })

  it('makes no account while the claims are closed: a typed 503 the phone reads as «not yet»', async () => {
    repository.loadClaimAvailability.mockResolvedValue({ claimsOpen: false, consentPublished: true })

    const { status, result } = await call()

    expect(status).toBe(503)
    expect(result).toEqual({
      status: 'SERVER_ERROR',
      message: 'Todavía no se reciben solicitudes. Intenta más adelante.',
    })
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('a database that cannot say whether claims are open is a connection problem, and no account is made', async () => {
    repository.loadClaimAvailability.mockRejectedValue(new AppError('SERVER_ERROR', 'down'))

    expect((await call()).status).toBe(503)
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('does not even ask the database for a request that is off or has no CAPTCHA', async () => {
    body = {}
    await call()
    configure({ deviceAccountsEnabled: false })
    await call()

    expect(repository.loadClaimAvailability).not.toHaveBeenCalled()
  })

  it('is off unless the flag is a literal true: the route answers as if it did not exist', async () => {
    for (const off of [false, '', 'true', 1, undefined]) {
      configure({ deviceAccountsEnabled: off })

      const { status, result } = await call()

      expect(status).toBe(404)
      expect(result).toEqual({ status: 'NOT_FOUND', message: 'Esta función no está disponible.' })
    }
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('asks for the CAPTCHA by default and refuses a request without one before the auth API sees it', async () => {
    for (const sent of [{}, null, undefined, { captchaToken: '' }]) {
      body = sent

      const { status, result } = await call()

      expect(status).toBe(400)
      expect(result).toEqual({
        status: 'BAD_REQUEST',
        message: 'Falta la verificación de seguridad.',
      })
    }
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('keeps asking for it unless the flag is a literal false', async () => {
    body = {}
    for (const stays of [true, '', 'false', 0, undefined]) {
      configure({ deviceCaptchaRequired: stays })
      expect((await call()).status).toBe(400)
    }
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('with the CAPTCHA not required an empty body is enough, and nothing is passed through', async () => {
    configure({ deviceCaptchaRequired: false })
    body = undefined

    expect((await call()).status).toBe(200)
    expect(authApi.signUpAnonymous.mock.calls[0]?.[1]).toBeUndefined()
  })

  it('drops what it does not know of the body, such as the version of the app', async () => {
    body = { captchaToken: 'captcha-solved', appVersion: '1.4.0', role: 'admin' }

    expect((await call()).status).toBe(200)
    expect(authApi.signUpAnonymous).toHaveBeenCalledWith(expect.anything(), 'captcha-solved')
  })

  it('refuses a body that is not JSON', async () => {
    headers = { 'content-type': 'application/x-www-form-urlencoded' }

    expect((await call()).status).toBe(400)
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('an outage of the auth API answers 503 «sin conexión», never 401 or 403', async () => {
    for (const failure of [fetchError(500), fetchError(502), fetchError(null), fetchError(400)]) {
      authApi.signUpAnonymous.mockRejectedValueOnce(failure)

      const { status, result } = await call()

      expect(status).toBe(503)
      expect(result).toEqual({
        status: 'NETWORK',
        message: 'No hay conexión con el servidor. Intenta otra vez.',
      })
    }
    authApi.signUpAnonymous.mockRejectedValueOnce(new AppError('UNAUTHORIZED', 'nope'))
    expect((await call()).status).toBe(503)
  })

  it('a CAPTCHA that failed is a 400 the phone does not retry on its own: it solves a new one', async () => {
    for (const failure of [
      fetchError(400, { code: 400, error_code: 'captcha_failed', msg: 'captcha verification process failed' }),
      fetchError(400, { code: 400, msg: 'captcha protection: request disallowed' }),
    ]) {
      authApi.signUpAnonymous.mockRejectedValueOnce(failure)

      const { status, result } = await call()

      expect(status).toBe(400)
      expect(result).toEqual({
        status: 'BAD_REQUEST',
        message: 'La verificación de seguridad no es válida. Intenta con una nueva.',
      })
    }
  })

  it('a limit is a 429 that says when to come back, in the body and in Retry-After', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(
      fetchError(429, { code: 429, error_code: 'over_request_rate_limit' }, { 'retry-after': '120' }),
    )

    const { status, result } = await call()

    expect(status).toBe(429)
    expect(result).toEqual({
      status: 'CONFLICT',
      message: 'Hay muchos teléfonos activándose. Intenta en unos minutos.',
      payload: { retryAfterSeconds: 120 },
    })
    expect(String(responseHeaders['retry-after'])).toBe('120')
  })

  it('a limit with no Retry-After still says how long to wait', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(429))

    const { result } = await call()

    expect(result).toMatchObject({ payload: { retryAfterSeconds: 60 } })
    expect(String(responseHeaders['retry-after'])).toBe('60')
  })

  it('anonymous sign-ins turned off upstream is a 503 that is not «sin conexión», and the log names the setting', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(
      fetchError(422, { code: 422, error_code: 'anonymous_provider_disabled', msg: 'Anonymous sign-ins are disabled' }),
    )

    const { status, result } = await call()

    expect(status).toBe(503)
    expect(result).toEqual({
      status: 'SERVER_ERROR',
      message: 'La activación de cuentas no está disponible por ahora. Intenta más tarde.',
    })
    const logs = logged.error.mock.calls as unknown as Array<[string, Error]>
    expect(logs.some(([, error]) => error.message.includes('Allow anonymous sign-ins'))).toBe(true)
  })

  it('logs a failure through the logger, never a token', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(500))

    await call()
    await Promise.resolve()

    expect(logged.error).toHaveBeenCalledOnce()
    expect(JSON.stringify(logged.error.mock.calls)).not.toContain('captcha-solved')

    logged.error.mockClear()
    await call()
    expect(logged.error).not.toHaveBeenCalled()
  })
})
