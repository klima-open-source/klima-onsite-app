import type { H3Event } from 'h3'
import { isError } from 'h3'
import { createHmac } from 'node:crypto'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import { AccessOutcome, AccountStatus } from '~/features/people/types'
import { UserRole } from '~/types/user'
import activate from './activate.post'
import cedulaLogin from './cedula-login.post'

// The two open doors, from the request to the database's functions, with the real cédula module over stand-ins for
// the auth API and the database. What is asserted: the order (pre-check, account, bind), that a failed attempt makes
// no account, that every credential failure is one status and one body, and that nothing sensitive goes where it
// should not: no key, PIN or cédula to the auth API, to a log or back to the phone.

const authApi = vi.hoisted(() => ({ signUpAnonymous: vi.fn(), revokeSession: vi.fn() }))
vi.mock('~~/server/utils/auth-api', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/auth-api')>()),
  ...authApi,
}))

const access = vi.hoisted(() => ({
  precheckActivation: vi.fn(),
  precheckSignIn: vi.fn(),
  activateAccount: vi.fn(),
  signInWithCedula: vi.fn(),
}))
vi.mock('~~/server/utils/access-repository', () => access)

const account = vi.hoisted(() => ({ accountOf: vi.fn() }))
vi.mock('~~/server/utils/account-repository', () => account)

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

const PEPPER = 'pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'
const DIGEST = createHmac('sha256', PEPPER).update('52123456').digest('hex')
function configure(overrides: Record<string, unknown> = {}) {
  vi.stubGlobal('useRuntimeConfig', () => ({
    supabaseUrl: 'https://supabase.test',
    supabaseKey: 'publishable-test-key',
    cedulaPepper: PEPPER,
    deviceCaptchaRequired: false,
    nativeReportEnabled: true,
    nativeMinVersion: '',
    ...overrides,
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
const WORKER = { ...CREATED, role: UserRole.STOREKEEPER, nativeReport: true }

const OK = { outcome: AccessOutcome.OK, retryAfterSeconds: null, requiredConsent: null }
const refused = (outcome: AccessOutcome, extra: object = {}) => ({
  outcome,
  retryAfterSeconds: null,
  requiredConsent: null,
  ...extra,
})

const ACTIVATE_BODY = {
  cedula: '52.123.456',
  key: 'k7m2-qx9a',
  pin: '7351',
  consentVersion: '2026-12-03',
}
const LOGIN_BODY = { cedula: '52.123.456', pin: '7351' }

interface Door {
  name: string
  handler: (event: H3Event) => unknown
  body: Record<string, unknown>
  precheck: ReturnType<typeof vi.fn>
  bind: ReturnType<typeof vi.fn>
  neutral: string
}
const DOORS: Door[] = [
  {
    name: 'activate',
    handler: activate,
    body: ACTIVATE_BODY,
    precheck: access.precheckActivation,
    bind: access.activateAccount,
    neutral: 'La cédula o la clave no son correctas.',
  },
  {
    name: 'cedula-login',
    handler: cedulaLogin,
    body: LOGIN_BODY,
    precheck: access.precheckSignIn,
    bind: access.signInWithCedula,
    neutral: 'La cédula o el PIN no son correctos.',
  },
]

async function call(handler: (event: H3Event) => unknown) {
  try {
    return { status: 200, result: await handler({ context: {} } as H3Event) }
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
  for (const mock of [
    ...Object.values(authApi),
    ...Object.values(access),
    ...Object.values(account),
    ...Object.values(sessionCookies),
    logged.error,
  ]) {
    mock.mockReset()
  }
  configure()
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
  authApi.signUpAnonymous.mockResolvedValue({ user: CREATED, session: TOKENS })
  authApi.revokeSession.mockResolvedValue(undefined)
  account.accountOf.mockResolvedValue({ user: WORKER, account: AccountStatus.ACTIVE })
  for (const door of DOORS) {
    door.precheck.mockResolvedValue(OK)
    door.bind.mockResolvedValue(OK)
  }
})

describe.each(DOORS)('POST /api/auth/native/$name', (door) => {
  beforeEach(() => {
    body = { ...door.body }
  })

  it('checks first, makes the account second and binds third, and answers the session with her role', async () => {
    const order: string[] = []
    door.precheck.mockImplementation(async () => (order.push('precheck'), OK))
    authApi.signUpAnonymous.mockImplementation(
      async () => (order.push('account'), { user: CREATED, session: TOKENS }),
    )
    door.bind.mockImplementation(async () => (order.push('bind'), OK))

    const { status, result } = await call(door.handler)

    expect(order).toEqual(['precheck', 'account', 'bind'])
    expect(status).toBe(200)
    expect(result).toEqual({
      user: WORKER,
      session: TOKENS,
      client: { reportScreen: true, minVersion: null, account: AccountStatus.ACTIVE },
    })
    // The database is asked again with the new account's token, and the role is read with it too.
    expect(door.bind.mock.calls[0]?.[1]).toBe(TOKENS.accessToken)
    expect(account.accountOf.mock.calls[0]?.[2]).toBe(TOKENS.accessToken)
    expect(authApi.revokeSession).not.toHaveBeenCalled()
  })

  it('sets no cookie and keeps the answer from every cache', async () => {
    await call(door.handler)

    expect(sessionCookies.setAuthSession).not.toHaveBeenCalled()
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('sends the digest of the cédula to the database, never the cédula, and nothing of the person to the auth API', async () => {
    await call(door.handler)

    expect(door.precheck.mock.calls[0]?.[1]).toBe(DIGEST)
    const everything = JSON.stringify([
      door.precheck.mock.calls,
      door.bind.mock.calls,
      authApi.signUpAnonymous.mock.calls,
    ])
    expect(everything).not.toContain('52123456')
    expect(everything).not.toContain('52.123.456')
    // The auth API is asked for an account and told the CAPTCHA, if any: nothing else of what the phone sent.
    expect(authApi.signUpAnonymous.mock.calls[0]?.slice(1)).toEqual([undefined])
    expect(JSON.stringify(authApi.signUpAnonymous.mock.calls)).not.toContain('7351')
    expect(JSON.stringify(authApi.signUpAnonymous.mock.calls)).not.toContain('k7m2')
  })

  it('reads the same cédula typed any way as the same digest', async () => {
    await call(door.handler)
    body = { ...door.body, cedula: '052 123 456' }
    await call(door.handler)

    expect(door.precheck.mock.calls[1]?.[1]).toBe(door.precheck.mock.calls[0]?.[1])
  })

  it('every credential failure is one status and one body, and makes no account at all', async () => {
    const answers: unknown[] = []
    for (const outcome of [AccessOutcome.INVALID_CREDENTIALS]) {
      door.precheck.mockResolvedValue(refused(outcome))
      answers.push(await call(door.handler))
    }
    // Whatever made it fail — a wrong key or PIN, an unknown cédula, a retired person — the database says the same.
    door.precheck.mockResolvedValue(refused(AccessOutcome.INVALID_CREDENTIALS))
    body = { ...door.body, cedula: '80000001' }
    answers.push(await call(door.handler))
    body = { ...door.body, cedula: '1.234.567.890' }
    answers.push(await call(door.handler))

    expect(answers[0]).toEqual({
      status: 401,
      result: { status: 'UNAUTHORIZED', message: door.neutral },
    })
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1)
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
    expect(door.bind).not.toHaveBeenCalled()
  })

  it('a lock is a 429 with the seconds to wait, in the body and in Retry-After, and makes no account', async () => {
    door.precheck.mockResolvedValue(refused(AccessOutcome.LOCKED, { retryAfterSeconds: 900 }))

    const { status, result } = await call(door.handler)

    expect(status).toBe(429)
    expect(result).toEqual({
      status: 'CONFLICT',
      message: 'Demasiados intentos. Espera un momento e intenta de nuevo.',
      payload: { retryAfterSeconds: 900 },
    })
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('the kill switch is a typed 503, and makes no account', async () => {
    door.precheck.mockResolvedValue(refused(AccessOutcome.UNAVAILABLE))

    expect(await call(door.handler)).toEqual({
      status: 503,
      result: {
        status: 'SERVER_ERROR',
        message: 'Todavía no está disponible. Intenta más adelante.',
      },
    })
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('a consent text that changed is a 409 that carries the version to accept', async () => {
    door.precheck.mockResolvedValue(
      refused(AccessOutcome.CONSENT_REQUIRED, { requiredConsent: '2026-12-10' }),
    )

    expect(await call(door.handler)).toEqual({
      status: 409,
      result: {
        status: 'CONFLICT',
        message: 'La autorización de datos cambió. Acéptala de nuevo.',
        payload: { requiredConsent: '2026-12-10' },
      },
    })
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('a database that cannot be asked is a 503, never a wrong credential, and makes no account', async () => {
    door.precheck.mockRejectedValue(new AppError('SERVER_ERROR', 'down'))

    expect(await call(door.handler)).toEqual({
      status: 503,
      result: { status: 'NETWORK', message: 'No hay conexión con el servidor. Intenta otra vez.' },
    })
    expect(authApi.signUpAnonymous).not.toHaveBeenCalled()
  })

  it('when the database refuses at the binding the orphan account is closed and the phone is told the neutral failure', async () => {
    door.bind.mockResolvedValue(refused(AccessOutcome.INVALID_CREDENTIALS))

    expect(await call(door.handler)).toEqual({
      status: 401,
      result: { status: 'UNAUTHORIZED', message: door.neutral },
    })
    expect(authApi.revokeSession.mock.calls[0]?.[1]).toBe(TOKENS.accessToken)
    expect(account.accountOf).not.toHaveBeenCalled()
  })

  it('the pre-check is not trusted: a binding that fails after it is a failure whatever it said', async () => {
    door.precheck.mockResolvedValue(OK)
    door.bind.mockResolvedValue(refused(AccessOutcome.LOCKED, { retryAfterSeconds: 60 }))

    expect((await call(door.handler)).status).toBe(429)
    expect(authApi.revokeSession).toHaveBeenCalledOnce()
  })

  it('an outage at the binding closes the orphan too, and is a 503', async () => {
    door.bind.mockRejectedValue(new AppError('SERVER_ERROR', 'down'))
    authApi.revokeSession.mockRejectedValue(new AppError('NETWORK', 'down'))

    expect((await call(door.handler)).status).toBe(503)
    expect(authApi.revokeSession).toHaveBeenCalledOnce()
    // A session that cannot be closed is logged and nothing more: it is a role-less account.
    expect(logged.error).toHaveBeenCalled()
  })

  it('answers the session even when what is read afterwards (her role) cannot be: the account is bound', async () => {
    account.accountOf.mockResolvedValue({ user: CREATED, account: null })

    const { status, result } = await call(door.handler)

    expect(status).toBe(200)
    expect(result).toMatchObject({ session: TOKENS, client: { account: null } })
  })

  it('passes the CAPTCHA answer through and asks for none by default', async () => {
    body = { ...door.body, captchaToken: 'captcha-solved' }
    await call(door.handler)
    expect(authApi.signUpAnonymous.mock.calls[0]?.[1]).toBe('captcha-solved')

    authApi.signUpAnonymous.mockClear()
    body = { ...door.body }
    expect((await call(door.handler)).status).toBe(200)
    expect(authApi.signUpAnonymous.mock.calls[0]?.[1]).toBeUndefined()
  })

  it('asks for the CAPTCHA only when the server says so with a literal true', async () => {
    for (const stays of [false, '', 'true', 1, undefined]) {
      configure({ deviceCaptchaRequired: stays })
      expect((await call(door.handler)).status).toBe(200)
    }
    configure({ deviceCaptchaRequired: true })

    expect(await call(door.handler)).toEqual({
      status: 400,
      result: { status: 'BAD_REQUEST', message: 'Falta la verificación de seguridad.' },
    })
  })

  it('tells a CAPTCHA that failed, a limit and a setting that is off from an outage', async () => {
    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(400, { error_code: 'captcha_failed' }))
    expect((await call(door.handler)).status).toBe(400)

    authApi.signUpAnonymous.mockRejectedValueOnce(
      fetchError(429, { error_code: 'over_request_rate_limit' }, { 'retry-after': '120' }),
    )
    const limited = await call(door.handler)
    expect(limited.status).toBe(429)
    expect(limited.result).toMatchObject({ payload: { retryAfterSeconds: 120 } })
    expect(responseHeaders['retry-after']).toBe(120)

    authApi.signUpAnonymous.mockRejectedValueOnce(
      fetchError(422, { error_code: 'anonymous_provider_disabled' }),
    )
    expect((await call(door.handler)).status).toBe(503)
    const logs = logged.error.mock.calls as unknown as Array<[string, Error]>
    expect(logs.some(([, error]) => error.message.includes('Allow anonymous sign-ins'))).toBe(true)

    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(500))
    expect(await call(door.handler)).toEqual({
      status: 503,
      result: { status: 'NETWORK', message: 'No hay conexión con el servidor. Intenta otra vez.' },
    })
    expect(door.bind).not.toHaveBeenCalled()
  })

  it('refuses what is not valid before anything is asked, and a body that is not JSON', async () => {
    for (const bad of [
      null,
      {},
      { ...door.body, cedula: '1234' },
      { ...door.body, cedula: 'E1234567' },
      { ...door.body, cedula: '' },
      { ...door.body, pin: '735' },
      { ...door.body, pin: '735192645' },
      { ...door.body, pin: '73a1' },
      { ...door.body, pin: 7351 },
    ]) {
      body = bad
      expect((await call(door.handler)).status, JSON.stringify(bad)).toBe(400)
    }
    headers = {}
    body = { ...door.body }
    expect((await call(door.handler)).status).toBe(400)
    expect(door.precheck).not.toHaveBeenCalled()
  })

  it('without a pepper it answers 500 and asks nothing', async () => {
    for (const pepper of [null, '', 'corta']) {
      configure({ cedulaPepper: pepper })
      expect((await call(door.handler)).status).toBe(500)
    }
    expect(door.precheck).not.toHaveBeenCalled()
  })

  it('never logs a key, a PIN, a cédula, a digest or a token', async () => {
    door.bind.mockRejectedValueOnce(new AppError('SERVER_ERROR', 'down'))
    await call(door.handler)
    authApi.signUpAnonymous.mockRejectedValueOnce(fetchError(500))
    await call(door.handler)

    const logs = JSON.stringify(logged.error.mock.calls)
    for (const secret of [
      'k7m2',
      'K7M2',
      '7351',
      '52123456',
      '52.123.456',
      DIGEST,
      TOKENS.accessToken,
      TOKENS.refreshToken,
    ]) {
      expect(logs).not.toContain(secret)
    }
  })
})

describe('POST /api/auth/native/activate only', () => {
  beforeEach(() => {
    body = { ...ACTIVATE_BODY }
  })

  it('refuses an easy PIN before anything is counted against the key, and never echoes it', async () => {
    for (const pin of ['0000', '1234', '4321', '1212', '1985', '2580', '5212', '3456']) {
      body = { ...ACTIVATE_BODY, pin }
      const { status, result } = await call(activate)

      expect(status, pin).toBe(400)
      expect(result).toEqual({
        status: 'BAD_REQUEST',
        message: 'Elige un PIN menos fácil de adivinar.',
      })
    }
    expect(access.precheckActivation).not.toHaveBeenCalled()
  })

  it("refuses the first and the last four digits of her own cédula, and not another person's", async () => {
    body = { ...ACTIVATE_BODY, pin: '5212' }
    expect((await call(activate)).status).toBe(400)
    body = { ...ACTIVATE_BODY, cedula: '73519264', pin: '5212' }
    expect((await call(activate)).status).toBe(200)
  })

  it('sends the key as typed to the database, in the body and nowhere else', async () => {
    await call(activate)

    expect(access.precheckActivation.mock.calls[0]?.[2]).toBe('k7m2-qx9a')
    expect(access.activateAccount.mock.calls[0]?.[2]).toEqual({
      digest: DIGEST,
      key: 'k7m2-qx9a',
      pin: '7351',
      consentVersion: '2026-12-03',
    })
  })
})

describe('POST /api/auth/native/cedula-login only', () => {
  it('does not refuse an easy PIN: it is checking one that already exists', async () => {
    body = { ...LOGIN_BODY, pin: '2580' }

    expect((await call(cedulaLogin)).status).toBe(200)
  })

  it('names the consent version only when it was sent', async () => {
    body = { ...LOGIN_BODY }
    await call(cedulaLogin)
    expect(access.precheckSignIn.mock.calls[0]?.[3]).toBeNull()
    expect(access.signInWithCedula.mock.calls[0]?.[2]).toEqual({
      digest: DIGEST,
      pin: '7351',
      consentVersion: null,
    })

    body = { ...LOGIN_BODY, consentVersion: '2026-12-10' }
    await call(cedulaLogin)
    expect(access.precheckSignIn.mock.calls[1]?.[3]).toBe('2026-12-10')
  })
})
