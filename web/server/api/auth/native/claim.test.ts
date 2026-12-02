import type { H3Event } from 'h3'
import { isError } from 'h3'
import { createHmac } from 'node:crypto'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClaimOutcome } from '~/features/people/types'
import type { UserRole } from '~/types/user'
import claim from './claim.post'

// The claim of a phone's account, from the request to the database's function, with the real cédula module,
// repository and transport over a stand-in `$fetch` that plays the database. What is asserted: the cédula never
// goes further than its digest, every outcome has its answer, and nothing the database knows about a cédula can be
// told from what comes back.

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

const fetcher = vi.fn()
let body: unknown = null
let headers: Record<string, string> = {}
let status = 200
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseStatus', (_event: unknown, code: number) => {
  status = code
})

const PEPPER = 'pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'
function configure(pepper: unknown) {
  vi.stubGlobal('useRuntimeConfig', () => ({
    supabaseUrl: 'https://supabase.test',
    supabaseKey: 'publishable-test-key',
    cedulaPepper: pepper,
  }))
}

const CLAIM = {
  cedula: '52.123.456',
  name: 'Ana Pérez',
  company: 'Solé',
  role: 'almacenista',
  code: 'ABC234',
  consentVersion: '2026-12-03',
}

function event(signedIn = true): H3Event {
  return {
    context: {
      user: signedIn ? { id: 'account-1', role: '' as UserRole } : null,
      accessToken: signedIn ? 'account-token' : null,
    },
  } as unknown as H3Event
}

async function call(signedIn = true) {
  status = 200
  try {
    const result = await claim(event(signedIn))
    return { status, result }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown }
  }
}

function databaseRefuses(code: string, message: string): FetchError {
  const error = new FetchError(
    '[POST] "https://supabase.test/rest/v1/rpc/claim_account": 400 Error',
  )
  error.response = { status: 400 } as Response
  error.data = { code, message }
  return error
}

beforeEach(() => {
  fetcher.mockReset()
  logged.error.mockClear()
  vi.stubGlobal('$fetch', fetcher)
  configure(PEPPER)
  body = { ...CLAIM }
  headers = { 'content-type': 'application/json' }
  fetcher.mockResolvedValue('recibido')
})

describe('POST /api/auth/native/claim', () => {
  it('claim answers 204 with no body whatever the database knows about the cédula', async () => {
    const known = await call()
    body = { ...CLAIM, cedula: '1.234.567.890' }
    const unknown = await call()
    body = { ...CLAIM, cedula: '80000001' }
    const linkedElsewhere = await call()

    expect(known).toEqual({ status: 204, result: null })
    expect(unknown).toEqual(known)
    expect(linkedElsewhere).toEqual(known)
  })

  it('sends the HMAC of the digits and their last four to the database, never the cédula', async () => {
    await call()

    const sent = fetcher.mock.calls[0]?.[1] as {
      body: Record<string, unknown>
      headers: Record<string, string>
    }
    expect(sent.body.p_cedula_hmac).toBe(
      createHmac('sha256', PEPPER).update('52123456').digest('hex'),
    )
    expect(sent.body.p_last4).toBe('3456')
    expect(sent.body).toMatchObject({
      p_name: 'Ana Pérez',
      p_company: 'Solé',
      p_consent_version: '2026-12-03',
      p_requested_role: 'almacenista',
      p_code: 'ABC234',
    })
    expect(sent.headers.Authorization).toBe('Bearer account-token')
    const everything = JSON.stringify(fetcher.mock.calls) + JSON.stringify(logged.error.mock.calls)
    expect(everything).not.toContain('52123456')
    expect(everything).not.toContain('52.123.456')
  })

  it('the same cédula typed differently reaches the database as the same digest', async () => {
    await call()
    body = { ...CLAIM, cedula: '52 123 456' }
    await call()
    body = { ...CLAIM, cedula: '052.123.456' }
    await call()

    const digests = fetcher.mock.calls.map(
      ([, options]) => (options as { body: { p_cedula_hmac: string } }).body.p_cedula_hmac,
    )
    expect(digests[1]).toBe(digests[0])
    expect(digests[2]).toBe(digests[0])
  })

  it('answers 401 to a request with no session, before anything else', async () => {
    const { status: code } = await call(false)

    expect(code).toBe(401)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('refuses a body that is not JSON, or not a claim, before the database sees it', async () => {
    headers = { 'content-type': 'text/plain' }
    expect((await call()).status).toBe(400)
    headers = { 'content-type': 'application/json' }

    for (const bad of [
      null,
      {},
      { ...CLAIM, role: 'admin' },
      { ...CLAIM, role: 'coordinador' },
      { ...CLAIM, name: 'A' },
      { ...CLAIM, cedula: '1234' },
      { ...CLAIM, cedula: 'abcdefgh' },
      { ...CLAIM, cedula: 'E1234567' },
      { ...CLAIM, cedula: '00000' },
      { ...CLAIM, consentVersion: '' },
      { ...CLAIM, code: undefined, solarversoId: undefined },
      { ...CLAIM, solarversoId: 1.5 },
    ]) {
      body = bad
      expect((await call()).status).toBe(400)
    }
    expect(fetcher).not.toHaveBeenCalled()
  })

  it("takes the project from the place's id when the phone has no code", async () => {
    body = { ...CLAIM, code: undefined, solarversoId: 540054 }

    expect((await call()).status).toBe(204)
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_solarverso_id: 540054, p_code: null },
    })
  })

  it('does not look at the database first: every well-formed claim reaches it once, whatever came before', async () => {
    for (const outcome of Object.values(ClaimOutcome)) {
      fetcher.mockResolvedValueOnce(outcome)
      await call()
    }
    fetcher.mockRejectedValueOnce(databaseRefuses('22023', 'Ya estás en esa obra.'))
    await call()

    expect(fetcher).toHaveBeenCalledTimes(Object.values(ClaimOutcome).length + 1)
  })
})

describe('what each outcome is told', () => {
  const TABLE: Array<[ClaimOutcome, number, string, string]> = [
    [
      ClaimOutcome.UNKNOWN_PROJECT,
      400,
      'BAD_REQUEST',
      'Esa obra o ese código no existen. Revisa el código de la obra.',
    ],
    [
      ClaimOutcome.CONSENT_NOT_PUBLISHED,
      503,
      'SERVER_ERROR',
      'La autorización de datos aún no está publicada. Intenta más adelante.',
    ],
    [
      ClaimOutcome.CONSENT_OUTDATED,
      409,
      'CONFLICT',
      'La autorización de datos cambió. Actualiza la app y acéptala de nuevo.',
    ],
    [
      ClaimOutcome.ALREADY_PENDING,
      409,
      'CONFLICT',
      'Ya tienes una solicitud esperando aprobación.',
    ],
    [
      ClaimOutcome.TOO_MANY_CLAIMS,
      429,
      'CONFLICT',
      'Ya enviaste varias solicitudes hoy. Intenta mañana.',
    ],
    [
      ClaimOutcome.TOO_MANY_CODES,
      429,
      'CONFLICT',
      'Escribiste varios códigos de obra incorrectos hoy. Intenta mañana.',
    ],
    [
      ClaimOutcome.CLAIMS_CLOSED,
      503,
      'SERVER_ERROR',
      'Todavía no se reciben solicitudes. Intenta más adelante.',
    ],
    [
      ClaimOutcome.QUEUE_FULL,
      429,
      'CONFLICT',
      'Hay muchas solicitudes en esa obra. Avisa al residente e intenta más tarde.',
    ],
  ]

  it('has an answer for every outcome of the database, and received is the only success', () => {
    expect(TABLE.map(([outcome]) => outcome).toSorted()).toEqual(
      Object.values(ClaimOutcome)
        .filter((outcome) => outcome !== ClaimOutcome.RECEIVED)
        .toSorted(),
    )
  })

  it.each(TABLE)('%s answers %i with its own words', async (outcome, code, kind, message) => {
    fetcher.mockResolvedValue(outcome)

    expect(await call()).toEqual({ status: code, result: { status: kind, message } })
  })

  it('tells the cap of the account and the cap of the same cédula in one voice: they are the same outcome', async () => {
    fetcher.mockResolvedValue(ClaimOutcome.TOO_MANY_CLAIMS)
    const account = await call()
    body = { ...CLAIM, cedula: '80000001' }
    const sameCedula = await call()

    expect(sameCedula).toEqual(account)
  })

  it('says one thing, with one status, for whatever the database finds wrong with the shape of the claim', async () => {
    const answers: unknown[] = []
    for (const message of [
      'La solicitud está incompleta.',
      'Ya estás en esa obra.',
      'Falta la obra: el lugar o el código.',
    ]) {
      fetcher.mockRejectedValueOnce(databaseRefuses('22023', message))
      answers.push(await call())
    }

    expect(answers[0]).toMatchObject({ status: 400 })
    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
  })

  it('an account that has a role in its token is refused with a 403', async () => {
    fetcher.mockRejectedValue(databaseRefuses('42501', 'Esta cuenta ya tiene un rol.'))

    expect(await call()).toEqual({
      status: 403,
      result: { status: 'FORBIDDEN', message: 'Esta cuenta no puede pedir acceso.' },
    })
  })
})

describe('without a pepper', () => {
  it('without a pepper the route answers 500, logs it clearly and stores nothing', async () => {
    for (const bad of [null, '', 'corta']) {
      configure(bad)
      logged.error.mockClear()

      const { status: code, result } = await call()

      expect(code).toBe(500)
      expect(result).toEqual({
        status: 'SERVER_ERROR',
        message: 'El servidor no está listo para recibir solicitudes. Intenta más tarde.',
      })
      expect(logged.error).toHaveBeenCalledOnce()
      const [, logError] = logged.error.mock.calls[0] as unknown as [string, Error]
      expect(logError.message).toContain('NUXT_CEDULA_PEPPER')
    }
    expect(fetcher).not.toHaveBeenCalled()
  })
})
