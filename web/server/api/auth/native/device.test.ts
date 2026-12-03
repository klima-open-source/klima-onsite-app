import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountStatus } from '~/features/people/types'
import type { UserRole } from '~/types/user'
import device from './device.post'

// The account of a phone: made before it tries to enter, open to the internet, bounded by what Supabase allows. What it
// must do: give back an account that can do nothing, set no cookie, forward nothing of the phone, pass a CAPTCHA
// answer through (and ask for none unless the server says so), and tell each failure from an outage.

const authApi = vi.hoisted(() => ({ signUpAnonymous: vi.fn() }))
vi.mock('~~/server/utils/auth-api', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/auth-api')>()),
  ...authApi,
}))

const access = vi.hoisted(() => ({ isCedulaAccessOpen: vi.fn() }))
vi.mock('~~/server/utils/access-repository', () => access)

const sessionCookies = vi.hoisted(() => ({ setAuthSession: vi.fn() }))
vi.mock('~~/server/utils/session', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/session')>()),
  ...sessionCookies,
}))

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

let body: unknown = null
let headers: Record<string, string> = {}
let responseHeaders: Record<string, string | number> = {}
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string | number) => {
  responseHeaders[name.toLowerCase()] = value
})

function configure(captchaRequired: unknown = false) {
  vi.stubGlobal('useRuntimeConfig', () => ({
    supabaseUrl: 'https://supabase.test',
    supabaseKey: 'publishable-test-key',
    nativeReportEnabled: true,
    nativeMinVersion: '',
    deviceCaptchaRequired: captchaRequired,
  }))
}

const TOKENS = { accessToken: 'access-anon-secret', refreshToken: 'refresh-anon-secret' }
const CREATED = {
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
    return { status: 200, result: await device({ context: {} } as H3Event) }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown }
  }
}

function fetchError(
  httpStatus: number | null,
  data?: unknown,
  headers: Record<string, string> = {},
) {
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
  authApi.signUpAnonymous.mockReset().mockResolvedValue({ user: CREATED, session: TOKENS })
  sessionCookies.setAuthSession.mockReset()
  access.isCedulaAccessOpen.mockReset().mockResolvedValue(true)
  logged.error.mockClear()
  configure()
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
  body = {}
})

describe('POST /api/auth/native/device', () => {
  it('makes no account while the way in is off: a closed switch is a typed 503 and Supabase is not asked', async () => {
    access.isCedulaAccessOpen.mockResolvedValue(false)

    expect(await call()).toMatchObject({ status: 503, result: { status: 'SERVER_ERROR' } })
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('gives back an account with no role and account sin_reclamar, in the native session shape', async () => {
    expect(await call()).toEqual({
      status: 200,
      result: {
        user: CREATED,
        session: TOKENS,
        client: { reportScreen: false, minVersion: null, account: AccountStatus.UNCLAIMED, endReason: null },
      },
    })
  })

  it('sets no cookie and keeps the answer from every cache', async () => {
    await call()

    expect(sessionCookies.setAuthSession).not.toHaveBeenCalled()
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('forwards nothing of the phone but the CAPTCHA answer, if there is one', async () => {
    body = { captchaToken: 'captcha-solved', appVersion: '1.4.0', role: 'admin' }
    await call()
    expect(authApi.signUpAnonymous.mock.calls[0]?.slice(1)).toEqual(['captcha-solved'])

    body = undefined
    await call()
    expect(authApi.signUpAnonymous.mock.calls[1]?.slice(1)).toEqual([undefined])
  })

  it('asks for the CAPTCHA only when the server says so with a literal true', async () => {
    for (const stays of [false, '', 'true', 1, undefined]) {
      configure(stays)
      expect((await call()).status).toBe(200)
    }
    configure(true)

    expect(await call()).toEqual({
      status: 400,
      result: { status: 'BAD_REQUEST', message: 'Falta la verificación de seguridad.' },
    })
  })

  it('refuses a body that is not JSON', async () => {
    headers = {}

    expect((await call()).status).toBe(400)
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('tells a CAPTCHA that failed, a limit and a setting that is off from an outage', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(400, { error_code: 'captcha_failed' }))
    expect((await call()).status).toBe(400)

    authApi.signUpAnonymous.mockRejectedValueOnce(
      fetchError(429, { error_code: 'over_request_rate_limit' }, { 'retry-after': '120' }),
    )
    const limited = await call()
    expect(limited.status).toBe(429)
    expect(limited.result).toMatchObject({ payload: { retryAfterSeconds: 120 } })
    expect(responseHeaders['retry-after']).toBe(120)

    authApi.signUpAnonymous.mockRejectedValueOnce(
      fetchError(422, { error_code: 'anonymous_provider_disabled' }),
    )
    expect((await call()).status).toBe(503)
    const logs = logged.error.mock.calls as unknown as Array<[string, Error]>
    expect(logs.some(([, error]) => error.message.includes('Allow anonymous sign-ins'))).toBe(true)

    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(500))
    expect(await call()).toEqual({
      status: 503,
      result: { status: 'NETWORK', message: 'No hay conexión con el servidor. Intenta otra vez.' },
    })
  })

  it('never logs a token, and logs nothing when it works', async () => {
    await call()
    expect(logged.error).not.toHaveBeenCalled()

    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(500))
    body = { captchaToken: 'captcha-solved' }
    await call()
    expect(JSON.stringify(logged.error.mock.calls)).not.toMatch(
      /captcha-solved|access-anon|refresh-anon/,
    )
  })
})
