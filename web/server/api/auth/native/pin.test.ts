import type { H3Event } from 'h3'
import { isError } from 'h3'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessOutcome } from '~/features/people/types'
import { UserRole } from '~/types/user'
import pin from './pin.post'

// How a signed-in person changes her PIN: the current one under the same lock as at the door, a new one that is not
// easy to guess, nothing of either in a log or back out.

const access = vi.hoisted(() => ({ changePin: vi.fn() }))
vi.mock('~~/server/utils/access-repository', () => access)

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

const PEPPER = 'pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'
vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: PEPPER }))

let body: unknown = null
let headers: Record<string, string> = {}
let responseHeaders: Record<string, string> = {}
let status = 200
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  responseHeaders[name.toLowerCase()] = value
})
vi.stubGlobal('setResponseStatus', (_event: unknown, code: number) => {
  status = code
})

const OK = { outcome: AccessOutcome.OK, retryAfterSeconds: null, requiredConsent: null }

async function call(signedIn = true) {
  status = 200
  const event = {
    context: {
      user: signedIn ? { id: 'u1', role: UserRole.STOREKEEPER } : null,
      accessToken: 'token',
    },
  } as unknown as H3Event
  try {
    const result = await pin(event)
    return { status, result }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown }
  }
}

beforeEach(() => {
  access.changePin.mockReset().mockResolvedValue(OK)
  logged.error.mockClear()
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
  body = { currentPin: '7351', newPin: '8264' }
})

describe('POST /api/auth/native/pin', () => {
  it('changes the PIN and answers 204, to be kept by no cache', async () => {
    expect(await call()).toEqual({ status: 204, result: null })
    expect(access.changePin).toHaveBeenCalledOnce()
    expect(access.changePin.mock.calls[0]?.[1]).toEqual({
      currentMac: createHmac('sha256', PEPPER).update('pin:7351').digest('hex'),
      newMac: createHmac('sha256', PEPPER).update('pin:8264').digest('hex'),
    })
    // What goes to the database is the digest: neither PIN as typed.
    expect(JSON.stringify(access.changePin.mock.calls)).not.toMatch(/7351|8264/)
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('answers 401 without a session, asking nothing', async () => {
    expect((await call(false)).status).toBe(401)
    expect(access.changePin).not.toHaveBeenCalled()
  })

  it('refuses an easy new PIN without echoing it, before the current one is asked', async () => {
    for (const newPin of ['0000', '1234', '1212', '1985', '2580']) {
      body = { currentPin: '7351', newPin }
      expect(await call()).toEqual({
        status: 400,
        result: { status: 'BAD_REQUEST', message: 'Elige un PIN menos fácil de adivinar.' },
      })
    }
    expect(access.changePin).not.toHaveBeenCalled()
  })

  it('refuses what is not a change, and a body that is not JSON', async () => {
    for (const bad of [
      null,
      {},
      { currentPin: '7351' },
      { currentPin: '', newPin: '8264' },
      { currentPin: '7351', newPin: '82' },
      { currentPin: '7351', newPin: '826a' },
    ]) {
      body = bad
      expect((await call()).status).toBe(400)
    }
    headers = {}
    body = { currentPin: '7351', newPin: '8264' }
    expect((await call()).status).toBe(400)
    expect(access.changePin).not.toHaveBeenCalled()
  })

  it('a wrong current PIN is the neutral 403 (never a 401: a client would renew the session and repeat it, counting twice) and a lock is a 429 with the seconds', async () => {
    access.changePin.mockResolvedValue({ ...OK, outcome: AccessOutcome.INVALID_CREDENTIALS })
    expect(await call()).toEqual({
      status: 403,
      result: {
        status: 'FORBIDDEN',
        message: 'La cédula o el PIN no son correctos.',
        payload: { reason: 'invalid_credentials' },
      },
    })

    access.changePin.mockResolvedValue({
      ...OK,
      outcome: AccessOutcome.LOCKED,
      retryAfterSeconds: 900,
    })
    const locked = await call()
    expect(locked.status).toBe(429)
    expect(locked.result).toMatchObject({ payload: { retryAfterSeconds: 900 } })
  })

  it('a PIN closed by ten failures in all is a 403 that says to ask for a reset', async () => {
    access.changePin.mockResolvedValue({ ...OK, outcome: AccessOutcome.RESET_REQUIRED })

    expect(await call()).toEqual({
      status: 403,
      result: {
        status: 'FORBIDDEN',
        message: 'Acceso bloqueado. Pide que te lo restablezcan.',
        payload: { reason: 'reset_required' },
      },
    })
  })

  it('logs neither PIN', async () => {
    await call()
    body = { currentPin: '7351', newPin: '1234' }
    await call()

    expect(JSON.stringify(logged.error.mock.calls)).not.toMatch(/7351|8264|1234/)
  })
})
