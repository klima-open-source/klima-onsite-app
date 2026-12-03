import type { H3Event } from 'h3'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isError } from 'h3'
import { cedulaDigest, credentialMac, refuseEasyPin, SecretKind, tryCedulaDigest } from './cedula'

// The only place a cédula is seen. What leaves it is a digest and the last four digits; what is asserted is that
// the digest is the HMAC the documentation says, that typing a cédula differently does not change it, that another
// pepper changes it, that a missing or short pepper refuses to work and that nothing sensitive reaches the log.

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

/** What `NUXT_CEDULA_PEPPER` must have at least: the documentation's 32. */
const MIN_CEDULA_PEPPER_LENGTH = 32
const PEPPER = 'una-pimienta-de-prueba-que-pasa-de-treinta-y-dos-caracteres'
const event = {} as H3Event

function withPepper(value: unknown) {
  vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: value }))
}

async function refusal(run: () => unknown): Promise<{ status: number; data: unknown }> {
  try {
    await run()
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, data: err.data }
  }
  throw new Error('it did not refuse')
}

beforeEach(() => {
  logged.error.mockClear()
  withPepper(PEPPER)
})

describe('cedulaDigest', () => {
  it('is the HMAC-SHA256 of the digits under the pepper, in hex, with the last four digits', () => {
    const { digest, last4 } = cedulaDigest(event, '1234567890')

    expect(digest).toBe(createHmac('sha256', PEPPER).update('1234567890').digest('hex'))
    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    expect(last4).toBe('7890')
  })

  it('reduces what was typed to digits: dots, spaces and dashes are not part of a cédula', () => {
    const plain = cedulaDigest(event, '1234567890')

    for (const typed of ['1.234.567.890', '1 234 567 890', ' 1234-567-890 ', '1.234.567.890\n']) {
      expect(cedulaDigest(event, typed)).toEqual(plain)
    }
  })

  it('hashes what normalizeCedula says: a leading zero is not a different person', () => {
    expect(cedulaDigest(event, '01234567')).toEqual(cedulaDigest(event, '1234567'))
    expect(cedulaDigest(event, '01234567').last4).toBe('4567')
    expect(cedulaDigest(event, '1.234.567').digest).toBe(
      createHmac('sha256', PEPPER).update('1234567').digest('hex'),
    )
  })

  it('gives the same digest to the same cédula and another to another pepper', () => {
    const first = cedulaDigest(event, '52123456').digest
    expect(cedulaDigest(event, '52123456').digest).toBe(first)

    withPepper('otra-pimienta-de-prueba-que-pasa-de-treinta-y-dos-caracteres')
    expect(cedulaDigest(event, '52123456').digest).not.toBe(first)
  })

  it('takes five to twelve digits and refuses anything else with a 400, naming no digit', async () => {
    for (const typed of ['1234', '1234567890123', 'abc', '12345a', '', '00000', 'E1234567', '１２３４５６７８']) {
      const { status, data } = await refusal(() => cedulaDigest(event, typed))
      expect(status).toBe(400)
      expect(data).toEqual({ status: 'BAD_REQUEST', message: 'La cédula no es válida.' })
      expect(JSON.stringify(data)).not.toContain(typed || 'never')
    }
    expect(cedulaDigest(event, '12345').last4).toBe('2345')
    expect(cedulaDigest(event, '123456789012').last4).toBe('9012')
  })
})

describe('the pepper', () => {
  it(`is at least ${MIN_CEDULA_PEPPER_LENGTH} characters, and a missing or short one refuses with a 500 and a clear log`, async () => {
    for (const bad of [
      undefined,
      null,
      '',
      'corta',
      'a'.repeat(MIN_CEDULA_PEPPER_LENGTH - 1),
      12345678,
      {},
    ]) {
      logged.error.mockClear()
      withPepper(bad)

      const { status, data } = await refusal(() => cedulaDigest(event, '1234567890'))

      expect(status).toBe(500)
      expect(data).toEqual({
        status: 'SERVER_ERROR',
        message: 'El servidor no está listo para recibir solicitudes. Intenta más tarde.',
      })
      expect(logged.error).toHaveBeenCalledOnce()
      const [scope, error] = logged.error.mock.calls[0] as unknown as [string, Error]
      expect(scope).toBe('cedula')
      expect(error.message).toContain('NUXT_CEDULA_PEPPER')
      // Neither the pepper nor the cédula is in what is logged.
      expect(JSON.stringify(logged.error.mock.calls)).not.toContain('1234567890')
      if (typeof bad === 'string' && bad) expect(error.message).not.toContain(bad)
    }
  })

  it('accepts exactly the minimum', () => {
    withPepper('p'.repeat(MIN_CEDULA_PEPPER_LENGTH))

    expect(cedulaDigest(event, '1234567890').digest).toMatch(/^[0-9a-f]{64}$/)
  })

  it('never logs the cédula or its digest when it works', () => {
    const { digest } = cedulaDigest(event, '1234567890')

    expect(logged.error).not.toHaveBeenCalled()
    expect(digest).toBeTruthy()
  })
})

describe('refuseEasyPin', () => {
  it('refuses the easy ones, the first and last four digits of her own cédula included, and never echoes the PIN', async () => {
    for (const [cedula, pin] of [
      ['58.291.746', '5829'],
      ['58291746', '1746'],
      ['58291746', '1234'],
      ['58291746', '0000'],
      ['58291746', '1985'],
      ['58291746', '2580'],
      ['0058291746', '1746'],
    ] as const) {
      const { status, data } = await refusal(() => refuseEasyPin(cedula, pin))
      expect(status).toBe(400)
      expect(data).toEqual({ status: 'BAD_REQUEST', message: 'Elige un PIN menos fácil de adivinar.' })
      expect(JSON.stringify(data)).not.toContain(pin)
    }
  })

  it('lets a PIN that is hers to choose through', () => {
    expect(() => refuseEasyPin('58291746', '7351')).not.toThrow()
    expect(() => refuseEasyPin('58291746', '2917')).not.toThrow()
    expect(() => refuseEasyPin('no es una cédula', '7351')).not.toThrow()
  })
})

describe('tryCedulaDigest', () => {
  it('gives the same digest as cedulaDigest, and null for what is no cédula, with no refusal', () => {
    expect(tryCedulaDigest(event, '1.234.567')).toEqual(cedulaDigest(event, '1234567'))
    for (const typed of ['1234', 'E1234567', '', '00000', 'abc']) {
      expect(tryCedulaDigest(event, typed)).toBeNull()
    }
  })

  it('still refuses to work without a pepper', async () => {
    withPepper('corta')

    const { status } = await refusal(() => tryCedulaDigest(event, '1234567'))
    expect(status).toBe(500)
  })
})

describe('credentialMac', () => {
  it('is the HMAC of the kind and the secret under the pepper, in hex', () => {
    expect(credentialMac(event, SecretKind.PIN, '7351')).toBe(createHmac('sha256', PEPPER).update('pin:7351').digest('hex'))
    expect(credentialMac(event, SecretKind.KEY, 'K7M2QX9A')).toBe(createHmac('sha256', PEPPER).update('key:K7M2QX9A').digest('hex'))
  })

  it('is not the same for a key and a PIN that read alike, nor under another pepper, and is never the secret', () => {
    expect(credentialMac(event, SecretKind.PIN, '7351')).not.toBe(credentialMac(event, SecretKind.KEY, '7351'))
    const before = credentialMac(event, SecretKind.PIN, '7351')
    withPepper('otra-pimienta-de-prueba-que-pasa-de-treinta-y-dos-caracteres')
    expect(credentialMac(event, SecretKind.PIN, '7351')).not.toBe(before)
    expect(before).toMatch(/^[0-9a-f]{64}$/)
    expect(before).not.toContain('7351')
  })

  it('refuses to work without a pepper', async () => {
    withPepper('')

    expect((await refusal(() => credentialMac(event, SecretKind.PIN, '7351'))).status).toBe(500)
  })
})
