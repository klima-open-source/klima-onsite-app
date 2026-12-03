import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessOutcome } from '~/features/people/types'
import { activateAccount, changePin, isCedulaAccessOpen, signInWithCedula } from './access-repository'

// The calls to the entry functions of the database: whose token is sent, what is in the body (a digest, never a key or
// a PIN), how each answer is read and what a function that is not there yet, one that refuses and an outage become.

vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const fetcher = vi.fn()
const event = { context: { accessToken: 'device-token' } } as unknown as H3Event
const DIGEST = 'a'.repeat(64)
const KEY_MAC = 'b'.repeat(64)
const PIN_MAC = 'c'.repeat(64)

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

describe('the calls that bind', () => {
  it('carry the token of the DEVICE account of the session, and only digests in the body', async () => {
    fetcher.mockResolvedValue(row('ok'))

    await activateAccount(event, { digest: DIGEST, keyMac: KEY_MAC, pinMac: PIN_MAC, consentVersion: '2026-12-03' })
    await signInWithCedula(event, { digest: DIGEST, pinMac: PIN_MAC, consentVersion: null })

    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      '/rest/v1/rpc/activate_account',
      '/rest/v1/rpc/sign_in_with_cedula',
    ])
    for (const [path, options] of fetcher.mock.calls as Array<
      [string, { headers: Record<string, string>; query?: unknown }]
    >) {
      expect(options.headers.Authorization).toBe('Bearer device-token')
      expect(options.query).toBeUndefined()
      expect(path).not.toMatch(/bbbb|cccc/)
    }
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_cedula_hmac: DIGEST, p_key_mac: KEY_MAC, p_pin_mac: PIN_MAC, p_consent_version: '2026-12-03' },
    })
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
      body: { p_cedula_hmac: DIGEST, p_pin_mac: PIN_MAC, p_consent_version: null },
    })
  })

  it.each([
    ['ok', AccessOutcome.OK],
    ['credenciales_invalidas', AccessOutcome.INVALID_CREDENTIALS],
    ['bloqueada', AccessOutcome.LOCKED],
    ['reinicio_necesario', AccessOutcome.RESET_REQUIRED],
    ['dispositivo_cerrado', AccessOutcome.DEVICE_CLOSED],
    ['no_disponible', AccessOutcome.UNAVAILABLE],
    ['consentimiento_requerido', AccessOutcome.CONSENT_REQUIRED],
  ])('reads the outcome %s', async (outcome, expected) => {
    fetcher.mockResolvedValue(
      row(outcome, outcome === 'bloqueada' ? 900 : null, outcome === 'consentimiento_requerido' ? '2026-12-10' : null),
    )

    expect(await signInWithCedula(event, { digest: DIGEST, pinMac: PIN_MAC, consentVersion: null })).toEqual({
      outcome: expected,
      retryAfterSeconds: outcome === 'bloqueada' ? 900 : null,
      requiredConsent: outcome === 'consentimiento_requerido' ? '2026-12-10' : null,
    })
  })

  it('refuse an outcome they do not know, instead of calling it a success', async () => {
    fetcher.mockResolvedValue(row('aprobada'))

    await expect(signInWithCedula(event, { digest: DIGEST, pinMac: PIN_MAC, consentVersion: null })).rejects.toThrow()
  })

  it('read a database without the function as «no disponible»', async () => {
    fetcher.mockRejectedValue(failure(404, { code: 'PGRST202', message: 'Could not find the function' }))

    expect(await signInWithCedula(event, { digest: DIGEST, pinMac: PIN_MAC, consentVersion: null })).toEqual({
      outcome: AccessOutcome.UNAVAILABLE,
      retryAfterSeconds: null,
      requiredConsent: null,
    })
  })

  it('read what the database RAISES on purpose (not a device account, a request built wrong) as the neutral failure', async () => {
    for (const code of ['42501', '22023']) {
      fetcher.mockRejectedValueOnce(failure(403, { code, message: 'Esta cuenta ya tiene un rol.' }))

      expect(
        await activateAccount(event, { digest: DIGEST, keyMac: KEY_MAC, pinMac: PIN_MAC, consentVersion: '2026-12-03' }),
      ).toEqual({ outcome: AccessOutcome.INVALID_CREDENTIALS, retryAfterSeconds: null, requiredConsent: null })
    }
  })

  it('tell an outage from a refusal of the credential: a timeout, a lock timeout, a failed check, an expired token all throw', async () => {
    for (const code of ['57014', '55P03', '23514', 'PGRST301', 'XX000']) {
      fetcher.mockRejectedValueOnce(failure(500, { code, message: 'the database said something' }))

      await expect(
        signInWithCedula(event, { digest: DIGEST, pinMac: PIN_MAC, consentVersion: null }),
      ).rejects.toThrow()
    }
    fetcher.mockRejectedValueOnce(failure(500, { message: 'down' }))
    await expect(
      activateAccount(event, { digest: DIGEST, keyMac: KEY_MAC, pinMac: PIN_MAC, consentVersion: '2026-12-03' }),
    ).rejects.toThrow()
  })
})

describe('changePin', () => {
  it('asks with the caller\'s own token, by digests, and reads the outcome', async () => {
    fetcher.mockResolvedValue(row('ok'))

    expect((await changePin(event, { currentMac: PIN_MAC, newMac: KEY_MAC })).outcome).toBe(AccessOutcome.OK)
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/change_pin')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer device-token' }),
      body: { p_current_mac: PIN_MAC, p_new_mac: KEY_MAC },
    })
  })

  it('says a wrong PIN is one, and an account with no PIN to change is a 403 of its own', async () => {
    fetcher.mockResolvedValueOnce(row('credenciales_invalidas'))
    expect((await changePin(event, { currentMac: PIN_MAC, newMac: KEY_MAC })).outcome).toBe(
      AccessOutcome.INVALID_CREDENTIALS,
    )

    fetcher.mockRejectedValueOnce(failure(403, { code: '42501', message: 'Esta cuenta no tiene un PIN que cambiar.' }))
    try {
      await changePin(event, { currentMac: PIN_MAC, newMac: KEY_MAC })
      throw new Error('it did not refuse')
    } catch (err) {
      expect(isError(err) && err.statusCode).toBe(403)
    }
  })
})

describe('whether the way in is open (no session: the public key)', () => {
  const noSession = { context: {} } as unknown as H3Event

  it('asks the database with the public key and reads its yes or no', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ supabaseUrl: 'https://supabase.test', supabaseKey: 'publishable-test-key' }))
    fetcher.mockResolvedValue(true)
    expect(await isCedulaAccessOpen(noSession)).toBe(true)
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/cedula_access_open')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: 'Bearer publishable-test-key' } })

    fetcher.mockResolvedValue(false)
    expect(await isCedulaAccessOpen(noSession)).toBe(false)
  })

  it('is closed when the database does not have the function yet', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ supabaseUrl: 'https://supabase.test', supabaseKey: 'publishable-test-key' }))
    fetcher.mockRejectedValue(failure(404, { code: 'PGRST202', message: 'Could not find the function' }))
    expect(await isCedulaAccessOpen(noSession)).toBe(false)
  })
})

describe('the pepper canary', () => {
  it('sends only the canary and reads ok or mismatch; a database without the function has nobody to mismatch', async () => {
    const { checkPepper } = await import('./access-repository')
    fetcher.mockResolvedValue('ok')
    expect(await checkPepper(event, 'd'.repeat(64))).toBe('ok')
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/access_check_pepper')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: { p_mac: 'd'.repeat(64) } })

    fetcher.mockResolvedValue('mismatch')
    expect(await checkPepper(event, 'd'.repeat(64))).toBe('mismatch')

    fetcher.mockRejectedValue(failure(404, { code: 'PGRST202', message: 'Could not find the function' }))
    expect(await checkPepper(event, 'd'.repeat(64))).toBe('ok')
  })
})

describe('the request to delete an account', () => {
  it('sends nothing, reads the time as an ISO string, and tells an unbound account in its own words', async () => {
    const { requestMyDeletion } = await import('./access-repository')
    fetcher.mockResolvedValue('2026-12-05T10:00:00+00:00')
    expect(await requestMyDeletion(event)).toBe('2026-12-05T10:00:00.000Z')
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/request_my_deletion')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: {}, headers: expect.objectContaining({ Authorization: 'Bearer device-token' }) })

    fetcher.mockRejectedValue(failure(403, { code: '42501', message: 'x' }))
    await expect(requestMyDeletion(event)).rejects.toMatchObject({ statusCode: 403, data: { payload: { reason: 'not_bound' } } })
  })
})
