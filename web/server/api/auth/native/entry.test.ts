import type { H3Event } from 'h3'
import { isError } from 'h3'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import { AccessOutcome, AccountStatus } from '~/features/people/types'
import { UserRole } from '~/types/user'
import activate from './activate.post'
import cedulaLogin from './cedula-login.post'

// The two doors of a DEVICE account, from the request to the database's functions, with the real cédula module over a
// stand-in for the database. What is asserted: the database is asked with the device's own session and only digests,
// every credential failure is one status and one body, and nothing sensitive goes where it should not.

const access = vi.hoisted(() => ({ activateAccount: vi.fn(), signInWithCedula: vi.fn() }))
const canary = vi.hoisted(() => ({ requirePepperCanary: vi.fn() }))
vi.mock('~~/server/utils/pepper-canary', () => canary)
vi.mock('~~/server/utils/access-repository', () => access)

const account = vi.hoisted(() => ({ accountOf: vi.fn() }))
vi.mock('~~/server/utils/account-repository', () => account)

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
const mac = (kind: string, secret: string) =>
  createHmac('sha256', PEPPER).update(`${kind}:${secret}`).digest('hex')
const DIGEST = createHmac('sha256', PEPPER).update('52123456').digest('hex')
function configure(pepper: unknown = PEPPER) {
  vi.stubGlobal('useRuntimeConfig', () => ({
    supabaseUrl: 'https://supabase.test',
    supabaseKey: 'publishable-test-key',
    cedulaPepper: pepper,
    nativeReportEnabled: true,
    nativeMinVersion: '',
  }))
}

const DEVICE = {
  id: '5d1f0f0e-0c1b-4f0e-8d84-0e3a7b9a1c11',
  email: '',
  name: null,
  role: '' as UserRole,
  avatar: null,
  created_at: '2026-12-03T10:00:00.000Z',
  updated_at: '2026-12-03T10:00:00.000Z',
}
const WORKER = { ...DEVICE, role: UserRole.STOREKEEPER, nativeReport: true }

const OK = { outcome: AccessOutcome.OK, retryAfterSeconds: null, requiredConsent: null }
const answer = (outcome: AccessOutcome, extra: object = {}) => ({
  outcome,
  retryAfterSeconds: null,
  requiredConsent: null,
  ...extra,
})

const ACTIVATE_BODY = { cedula: '52.123.456', key: '4829-1637', pin: '7351', consentVersion: '2026-12-03' }
const LOGIN_BODY = { cedula: '52.123.456', pin: '7351' }

interface Door {
  name: string
  handler: (event: H3Event) => unknown
  body: Record<string, unknown>
  attempt: ReturnType<typeof vi.fn>
  neutral: string
}
const DOORS: Door[] = [
  {
    name: 'activate',
    handler: activate,
    body: ACTIVATE_BODY,
    attempt: access.activateAccount,
    neutral: 'La cédula o la clave no son correctas.',
  },
  {
    name: 'cedula-login',
    handler: cedulaLogin,
    body: LOGIN_BODY,
    attempt: access.signInWithCedula,
    neutral: 'La cédula o el PIN no son correctos.',
  },
]

function eventFor(signedIn = true): H3Event {
  return {
    context: {
      user: signedIn ? DEVICE : null,
      accessToken: signedIn ? 'device-token' : null,
      accountRole: '',
      accountStatus: AccountStatus.UNCLAIMED,
    },
  } as unknown as H3Event
}

async function call(handler: (event: H3Event) => unknown, signedIn = true) {
  const event = eventFor(signedIn)
  try {
    return { status: 200, result: await handler(event), event }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown, event }
  }
}

beforeEach(() => {
  for (const mock of [...Object.values(access), ...Object.values(account), logged.error]) mock.mockReset()
  configure()
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
  account.accountOf.mockResolvedValue({ user: WORKER, account: AccountStatus.ACTIVE })
  for (const door of DOORS) door.attempt.mockResolvedValue(OK)
})

describe.each(DOORS)('POST /api/auth/native/$name', (door) => {
  beforeEach(() => {
    body = { ...door.body }
  })

  it('asks the database once, with the device\'s session, and answers who she is now — no new session', async () => {
    const { status, result, event } = await call(door.handler)

    expect(status).toBe(200)
    expect(result).toEqual({
      user: WORKER,
      client: { reportScreen: true, minVersion: null, account: AccountStatus.ACTIVE, endReason: null },
    })
    expect(door.attempt).toHaveBeenCalledOnce()
    expect(door.attempt.mock.calls[0]?.[0]).toBe(event)
    expect(Object.keys(result as object)).toEqual(['user', 'client'])
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('reads her role again after she is bound: the middleware kept «no role» for the request', async () => {
    const { event } = await call(door.handler)

    expect(event.context.accountRole).toBeUndefined()
    expect(event.context.accountStatus).toBeUndefined()
    expect(account.accountOf.mock.calls[0]?.[2]).toBe('device-token')
  })

  it('needs the session of a device account', async () => {
    expect((await call(door.handler, false)).status).toBe(401)
    expect(door.attempt).not.toHaveBeenCalled()
  })

  it('sends digests to the database — of the cédula, the key and the PIN — and never anything as typed', async () => {
    await call(door.handler)

    const sent = JSON.stringify(door.attempt.mock.calls[0]?.[1])
    expect(sent).toContain(DIGEST)
    expect(sent).toContain(mac('pin', '7351'))
    if (door.name === 'activate') expect(sent).toContain(mac('key', '48291637'))
    for (const typed of ['52123456', '52.123.456', '4829', '1637', '"7351"']) {
      expect(sent).not.toContain(typed)
    }
  })

  it('reads a cédula typed any way as the same digest', async () => {
    await call(door.handler)
    body = { ...door.body, cedula: '052 123 456' }
    await call(door.handler)

    expect(door.attempt.mock.calls[1]?.[1].digest).toBe(door.attempt.mock.calls[0]?.[1].digest)
  })

  it('every credential failure is one status and one body', async () => {
    const answers: unknown[] = []
    for (const cedula of ['52123456', '80000001', '1.234.567.890']) {
      door.attempt.mockResolvedValue(answer(AccessOutcome.INVALID_CREDENTIALS))
      body = { ...door.body, cedula }
      const { status, result } = await call(door.handler)
      answers.push({ status, result })
    }

    // 403, never 401: a 401 means «no valid session», and a client that reads it so repeats the call (it counts twice).
    expect(answers[0]).toEqual({
      status: 403,
      result: { status: 'FORBIDDEN', message: door.neutral, payload: { reason: 'invalid_credentials' } },
    })
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1)
    expect(account.accountOf).not.toHaveBeenCalled()
  })

  it('a locked device is a 429 with the seconds to wait', async () => {
    door.attempt.mockResolvedValue(answer(AccessOutcome.LOCKED, { retryAfterSeconds: 900 }))

    expect(await call(door.handler)).toMatchObject({
      status: 429,
      result: {
        status: 'CONFLICT',
        message: 'Demasiados intentos. Espera un momento e intenta de nuevo.',
        payload: { retryAfterSeconds: 900 },
      },
    })
  })

  it('a credential closed by ten failures in all is a 403 that says to ask for a reset', async () => {
    door.attempt.mockResolvedValue(answer(AccessOutcome.RESET_REQUIRED))

    expect(await call(door.handler)).toMatchObject({
      status: 403,
      result: {
        status: 'FORBIDDEN',
        message: 'Acceso bloqueado. Pide que te lo restablezcan.',
        payload: { reason: 'reset_required' },
      },
    })
  })

  it('a device closed by twenty failures is a 403 that says the phone must be replaced', async () => {
    door.attempt.mockResolvedValue(answer(AccessOutcome.DEVICE_CLOSED))

    expect(await call(door.handler)).toMatchObject({
      status: 403,
      result: { status: 'FORBIDDEN', payload: { reason: 'device_closed' } },
    })
  })

  it('the kill switch is a typed 503', async () => {
    door.attempt.mockResolvedValue(answer(AccessOutcome.UNAVAILABLE))

    expect(await call(door.handler)).toMatchObject({
      status: 503,
      result: { status: 'SERVER_ERROR', message: 'Todavía no está disponible. Intenta más adelante.' },
    })
  })

  it('a consent text that changed is a 409 that carries the version to accept', async () => {
    door.attempt.mockResolvedValue(answer(AccessOutcome.CONSENT_REQUIRED, { requiredConsent: '2026-12-10' }))

    expect(await call(door.handler)).toMatchObject({
      status: 409,
      result: {
        status: 'CONFLICT',
        message: 'La autorización de datos cambió. Acéptala de nuevo.',
        payload: { requiredConsent: '2026-12-10' },
      },
    })
  })

  it('a database that cannot be asked is a 503, never a wrong credential', async () => {
    door.attempt.mockRejectedValue(new AppError('SERVER_ERROR', 'down'))

    expect(await call(door.handler)).toMatchObject({
      status: 503,
      result: { status: 'NETWORK', message: 'No hay conexión con el servidor. Intenta otra vez.' },
    })
  })

  it('answers who she is even when her role cannot be read afterwards: she is bound, and the phone asks again', async () => {
    account.accountOf.mockResolvedValue({ user: DEVICE, account: null })

    expect(await call(door.handler)).toMatchObject({ status: 200, result: { client: { account: null } } })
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
    expect(door.attempt).not.toHaveBeenCalled()
  })

  it('without a pepper it answers 500 and asks nothing', async () => {
    for (const pepper of [null, '', 'corta']) {
      configure(pepper)
      expect((await call(door.handler)).status).toBe(500)
    }
    expect(door.attempt).not.toHaveBeenCalled()
  })

  it('never logs a key, a PIN, a cédula, a digest or a token', async () => {
    door.attempt.mockRejectedValueOnce(new AppError('SERVER_ERROR', 'down'))
    await call(door.handler)

    const logs = JSON.stringify(logged.error.mock.calls)
    for (const secret of ['4829', '1637', '7351', '52123456', '52.123.456', DIGEST, 'device-token', mac('pin', '7351')]) {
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
      expect(result).toEqual({ status: 'BAD_REQUEST', message: 'Elige un PIN menos fácil de adivinar.' })
    }
    expect(access.activateAccount).not.toHaveBeenCalled()
  })

  it('refuses the first and the last four digits of her own cédula, and not another person\'s', async () => {
    body = { ...ACTIVATE_BODY, pin: '5212' }
    expect((await call(activate)).status).toBe(400)
    body = { ...ACTIVATE_BODY, cedula: '73519264', pin: '5212' }
    expect((await call(activate)).status).toBe(200)
  })

  it('reads the key as typed — eight digits, any spaces or hyphens ignored — before it is digested', async () => {
    for (const key of ['4829-1637', '48291637', ' 4829 1637 ']) {
      body = { ...ACTIVATE_BODY, key }
      await call(activate)
    }

    const macs = access.activateAccount.mock.calls.map(([, input]) => input.keyMac)
    expect(new Set(macs).size).toBe(1)
    expect(macs[0]).toBe(mac('key', '48291637'))
  })

  it('a key that is not eight digits still reaches the database as what it was typed, so the failure counts', async () => {
    body = { ...ACTIVATE_BODY, key: 'K7M2QX9A' }
    await call(activate)
    expect(access.activateAccount.mock.calls.at(-1)?.[1].keyMac).toBe(mac('key', 'K7M2QX9A'))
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
    expect(access.signInWithCedula.mock.calls[0]?.[1]).toEqual({
      digest: DIGEST,
      pinMac: mac('pin', '7351'),
      consentVersion: null,
    })

    body = { ...LOGIN_BODY, consentVersion: '2026-12-10' }
    await call(cedulaLogin)
    expect(access.signInWithCedula.mock.calls[1]?.[1].consentVersion).toBe('2026-12-10')
  })
})
