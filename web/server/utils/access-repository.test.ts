import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessOutcome } from '~/features/people/types'
import {
  activateAccount,
  changePin,
  precheckActivation,
  precheckSignIn,
  signInWithCedula,
} from './access-repository'

// The calls to the entry functions of the database: whose token is sent, what is in the body (a key and a PIN go only
// there), how each answer is read and what a function that is not there yet, or one that refuses, becomes.

vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const fetcher = vi.fn()
const event = { context: { accessToken: 'user-token' } } as unknown as H3Event
const DIGEST = 'a'.repeat(64)

function failure(status: number, data: unknown): FetchError {
  const error = new FetchError(`[POST] "https://supabase.test/rest/v1/rpc/x": ${status} Error`)
  error.response = { status } as Response
  error.data = data
  return error
}

const row = (outcome: string, retry: number | null = null, consent: string | null = null) => [
  { outcome, retry_after_seconds: retry, required_consent: consent },
]

beforeEach(() => {
  fetcher.mockReset()
  vi.stubGlobal('$fetch', fetcher)
})

describe('the pre-checks', () => {
  it('ask as a visitor, with the public key, and send the key and the PIN in the body only', async () => {
    fetcher.mockResolvedValue(row('ok'))

    await precheckActivation(event, DIGEST, 'K7M2QX9A', '2026-12-03')
    await precheckSignIn(event, DIGEST, '7351', null)

    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      '/rest/v1/rpc/precheck_activation',
      '/rest/v1/rpc/precheck_sign_in',
    ])
    for (const [path, options] of fetcher.mock.calls as Array<
      [string, { headers: Record<string, string>; body: unknown; query?: unknown }]
    >) {
      expect(options.headers.Authorization).toBe('Bearer publishable-test-key')
      expect(options.query).toBeUndefined()
      expect(path).not.toMatch(/K7M2|7351/)
    }
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_cedula_hmac: DIGEST, p_key: 'K7M2QX9A', p_consent_version: '2026-12-03' },
    })
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
      body: { p_cedula_hmac: DIGEST, p_pin: '7351', p_consent_version: null },
    })
  })

  it.each([
    ['ok', AccessOutcome.OK],
    ['credenciales_invalidas', AccessOutcome.INVALID_CREDENTIALS],
    ['bloqueada', AccessOutcome.LOCKED],
    ['no_disponible', AccessOutcome.UNAVAILABLE],
    ['consentimiento_requerido', AccessOutcome.CONSENT_REQUIRED],
    ['pin_no_valido', AccessOutcome.PIN_REFUSED],
  ])('reads the outcome %s', async (outcome, expected) => {
    fetcher.mockResolvedValue(
      row(
        outcome,
        outcome === 'bloqueada' ? 900 : null,
        outcome === 'consentimiento_requerido' ? '2026-12-10' : null,
      ),
    )

    expect(await precheckActivation(event, DIGEST, 'K7M2QX9A', '2026-12-03')).toEqual({
      outcome: expected,
      retryAfterSeconds: outcome === 'bloqueada' ? 900 : null,
      requiredConsent: outcome === 'consentimiento_requerido' ? '2026-12-10' : null,
    })
  })

  it('refuse an outcome they do not know, instead of calling it a success', async () => {
    fetcher.mockResolvedValue(row('aprobada'))

    await expect(precheckActivation(event, DIGEST, 'K7M2QX9A', '2026-12-03')).rejects.toThrow()
  })

  it('read a database without the function as «no disponible»', async () => {
    fetcher.mockRejectedValue(
      failure(404, { code: 'PGRST202', message: 'Could not find the function' }),
    )

    expect(await precheckSignIn(event, DIGEST, '7351', null)).toEqual({
      outcome: AccessOutcome.UNAVAILABLE,
      retryAfterSeconds: null,
      requiredConsent: null,
    })
  })

  it('fail on an outage, which is never read as a wrong credential', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'down' }))

    await expect(precheckSignIn(event, DIGEST, '7351', null)).rejects.toThrow()
  })
})

describe('the calls that bind', () => {
  it('carry the token of the NEW account, not the session of anyone else', async () => {
    fetcher.mockResolvedValue(row('ok'))

    await activateAccount(event, 'new-account-token', {
      digest: DIGEST,
      key: 'K7M2QX9A',
      pin: '7351',
      consentVersion: '2026-12-03',
    })
    await signInWithCedula(event, 'new-account-token', {
      digest: DIGEST,
      pin: '7351',
      consentVersion: null,
    })

    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      '/rest/v1/rpc/activate_account',
      '/rest/v1/rpc/sign_in_with_cedula',
    ])
    for (const [, options] of fetcher.mock.calls as Array<
      [string, { headers: Record<string, string> }]
    >) {
      expect(options.headers.Authorization).toBe('Bearer new-account-token')
    }
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: {
        p_cedula_hmac: DIGEST,
        p_key: 'K7M2QX9A',
        p_pin: '7351',
        p_consent_version: '2026-12-03',
      },
    })
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
      body: { p_cedula_hmac: DIGEST, p_pin: '7351', p_consent_version: null },
    })
  })

  it("read what the database RAISES (an account already someone's, a token with a role) as the neutral failure", async () => {
    fetcher.mockRejectedValue(
      failure(403, { code: '42501', message: 'Esta cuenta ya es de otra persona.' }),
    )

    expect(
      await activateAccount(event, 'new-account-token', {
        digest: DIGEST,
        key: 'K7M2QX9A',
        pin: '7351',
        consentVersion: '2026-12-03',
      }),
    ).toEqual({
      outcome: AccessOutcome.INVALID_CREDENTIALS,
      retryAfterSeconds: null,
      requiredConsent: null,
    })
  })

  it('fail on an outage', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'down' }))

    await expect(
      signInWithCedula(event, 'new-account-token', {
        digest: DIGEST,
        pin: '7351',
        consentVersion: null,
      }),
    ).rejects.toThrow()
  })
})

describe('changePin', () => {
  it("asks with the caller's own token and reads the outcome", async () => {
    fetcher.mockResolvedValue(row('ok'))

    expect((await changePin(event, '7351', '8264')).outcome).toBe(AccessOutcome.OK)
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/change_pin')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
      body: { p_current: '7351', p_new: '8264' },
    })
  })

  it('says a wrong PIN is one, and an account with no PIN to change is a 403 of its own', async () => {
    fetcher.mockResolvedValueOnce(row('credenciales_invalidas'))
    expect((await changePin(event, '0000', '8264')).outcome).toBe(AccessOutcome.INVALID_CREDENTIALS)

    fetcher.mockRejectedValueOnce(
      failure(403, { code: '42501', message: 'Esta cuenta no tiene un PIN que cambiar.' }),
    )
    try {
      await changePin(event, '0000', '8264')
      throw new Error('it did not refuse')
    } catch (err) {
      expect(isError(err) && err.statusCode).toBe(403)
    }
  })

  it('needs a session', async () => {
    await expect(changePin({ context: {} } as H3Event, '7351', '8264')).rejects.toMatchObject({
      statusCode: 401,
    })
    expect(fetcher).not.toHaveBeenCalled()
  })
})
