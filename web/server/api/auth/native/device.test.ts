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

function fetchError(httpStatus: number | null) {
  const error = new FetchError(
    httpStatus === null
      ? '[POST] "https://supabase.test/auth/v1/signup": <no response> fetch failed'
      : `[POST] "https://supabase.test/auth/v1/signup": ${httpStatus} Error`,
  )
  if (httpStatus !== null) {
    error.response = { status: httpStatus } as Response
    error.data = { code: httpStatus, msg: 'anonymous_provider_disabled' }
  }
  return error
}

beforeEach(() => {
  authApi.signUpAnonymous.mockReset()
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

  it('a refusal, a limit or an outage of the auth API answers 503, never 401 or 403', async () => {
    for (const failure of [
      fetchError(400),
      fetchError(422),
      fetchError(429),
      fetchError(500),
      fetchError(null),
    ]) {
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

  it('logs a failure through the logger, never a token', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(429))

    await call()
    await Promise.resolve()

    expect(logged.error).toHaveBeenCalledOnce()
    expect(JSON.stringify(logged.error.mock.calls)).not.toContain('captcha-solved')

    logged.error.mockClear()
    await call()
    expect(logged.error).not.toHaveBeenCalled()
  })
})
