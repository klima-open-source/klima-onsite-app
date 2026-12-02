import type { H3Event } from 'h3'
import type { Permission } from '~/config/permissions'
import type { User } from '~/types/user'
import type * as Supabase from '~~/server/utils/supabase'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { logger } from '~/core/logger'
import { hasPermission } from '~/core/permissions'
import { UserRole } from '~/types/user'
import record from './events.post'
import farms from './farms.get'

// What the farm entry endpoints send to the database and answer. The database is a stand-in (its side is
// `supabase/tests/access.sql`, blocks 118–118g): which function each request ends in, with exactly what, and
// what the server answers on its own, are the real ones.

const supabase = vi.hoisted(() => ({
  supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>(),
}))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  ...supabase,
}))

let body: unknown = null
vi.stubGlobal('readBody', async () => body)
const setResponseStatus = vi.fn()
vi.stubGlobal('setResponseStatus', setResponseStatus)
const headers = { sent: {} as Record<string, string>, asked: {} as Record<string, string> }
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  headers.sent[name] = value
})
vi.stubGlobal(
  'getRequestHeader',
  (_event: unknown, name: string) => headers.asked[name.toLowerCase()],
)

const FARM = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const OTHER_FARM = '3c4d5e6f-7081-4923-8b4c-5d6e7f809102'
const ENTRY_1 = '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const ENTRY_2 = '7b4d3e2f-1a0b-4c9d-8e8f-7a6b5c4d3e2f'
const ENTRY_3 = '8c5e4f3a-2b1c-4d0e-9f9a-8b7c6d5e4f3a'
const DEVICE = '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b'

const KNOWN_ROLES = Object.values(UserRole)

/** What the phone must never send and the server must never keep. */
const POSITION = {
  latitude: 9.51234,
  longitude: -74.49876,
  accuracyM: 12.5,
  accuracy: 12.5,
  distanceM: 41.7,
  location: { latitude: 9.51234, longitude: -74.49876 },
}
const POSITION_TRACE =
  /9\.51234|74\.49876|12\.5|41\.7|latitude|longitude|accuracy|distance|location/i

function person(role: string): User {
  return {
    id: `${role}-id`,
    email: `${role}@x.test`,
    name: null,
    role: role as UserRole,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function eventAs(role: string) {
  const requirePermission = vi.fn((permission: Permission) => {
    if (!hasPermission(ROLE_PERMISSIONS, role, permission)) {
      throw createError({ statusCode: 403, statusMessage: 'denied' })
    }
  })
  return {
    context: { requirePermission, user: person(role), accessToken: 'token' },
  } as unknown as H3Event & { context: { requirePermission: typeof requirePermission } }
}

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

async function messageOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return ''
  } catch (err) {
    if (!isError(err)) throw err
    return (err.data as { message?: string } | undefined)?.message ?? ''
  }
}

/** The status and the body an error answers with. */
async function errorOf(promise: Promise<unknown>): Promise<{ statusCode: number; data: unknown }> {
  try {
    await promise
  } catch (err) {
    if (!isError(err)) throw err
    return { statusCode: err.statusCode, data: err.data }
  }
  throw new Error('no error')
}

/** The one call the request ended in: which function and with what body. */
function sent() {
  expect(supabase.supabaseRequest).toHaveBeenCalledTimes(1)
  const [, , path, request] = supabase.supabaseRequest.mock.calls[0] ?? []
  return { path, body: request?.body }
}

const logs = {
  error: vi.spyOn(console, 'error'),
  warn: vi.spyOn(console, 'warn'),
  log: vi.spyOn(console, 'log'),
  info: vi.spyOn(console, 'info'),
}

beforeEach(() => {
  supabase.supabaseRequest.mockReset()
  vi.spyOn(logger, 'error')
    .mockClear()
    .mockImplementation(() => '')
  for (const spy of Object.values(logs)) spy.mockClear().mockImplementation(() => undefined)
  body = null
  headers.sent = {}
  headers.asked = {}
  setResponseStatus.mockClear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-02T15:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

const ENTRY = {
  id: ENTRY_1,
  projectId: FARM,
  kind: 'llegada',
  occurredAt: '2026-12-02T14:40:00Z',
  deviceId: DEVICE,
  radiusM: 300,
  mocked: false,
  elapsedMs: 120000,
  bootCount: 7,
  autoTime: true,
}

/** What the database answers for a batch: one row per entry it was given, by its place in the array. */
const answered = (...outcomes: string[]) =>
  outcomes.map((outcome, index) => ({ ordinal: index + 1, id: null, outcome }))

/** Makes the database refuse the call with this status and message, the way PostgREST does. */
const refuseWith = (status: number, message: string) =>
  supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
    const err = Object.assign(new FetchError('refused'), {
      response: { status },
      data: { message },
    })
    if (request?.tolerate?.(err)) return null
    throw err
  })

describe('POST /api/presence/events', () => {
  it('stores the entries with the time corrected by clientNow, and answers each one in its place', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado', 'repetido'))
    // The phone is 10 minutes behind: every time it says is moved forward by the same ten.
    body = {
      clientNow: '2026-12-02T14:50:00Z',
      events: [
        ENTRY,
        {
          ...ENTRY,
          id: ENTRY_2,
          kind: 'salida',
          occurredAt: '2026-12-02T14:45:00Z',
          projectId: OTHER_FARM,
        },
      ],
    }

    const event = eventAs(UserRole.RESIDENT)
    await expect(record(event)).resolves.toEqual({
      results: [
        { id: ENTRY_1, outcome: 'guardado' },
        { id: ENTRY_2, outcome: 'repetido' },
      ],
    })

    expect(event.context.requirePermission).toHaveBeenCalledWith('presence:write')
    expect(sent()).toEqual({
      path: '/rpc/record_presence_events',
      body: {
        p_events: [
          {
            id: ENTRY_1,
            projectId: FARM,
            kind: 'llegada',
            occurredAt: '2026-12-02T14:50:00.000Z',
            clientOccurredAt: '2026-12-02T14:40:00Z',
            deviceId: DEVICE,
            accountId: null,
            exitObserved: null,
            radiusM: 300,
            mocked: false,
            elapsedMs: 120000,
            bootCount: 7,
            autoTime: true,
          },
          {
            id: ENTRY_2,
            projectId: OTHER_FARM,
            kind: 'salida',
            occurredAt: '2026-12-02T14:55:00.000Z',
            clientOccurredAt: '2026-12-02T14:45:00Z',
            deviceId: DEVICE,
            accountId: null,
            exitObserved: null,
            radiusM: 300,
            mocked: false,
            elapsedMs: 120000,
            bootCount: 7,
            autoTime: true,
          },
        ],
      },
    })
  })

  it('a clock that is nearly right, or none, leaves the times alone and sends no claim', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado'))
    body = { clientNow: '2026-12-02T15:02:00Z', events: [ENTRY] }
    await record(eventAs(UserRole.OM_TECHNICIAN))
    expect((sent().body as { p_events: object[] }).p_events[0]).toMatchObject({
      occurredAt: '2026-12-02T14:40:00Z',
      clientOccurredAt: null,
    })

    supabase.supabaseRequest.mockClear()
    body = { events: [ENTRY] }
    await record(eventAs(UserRole.OM_TECHNICIAN))
    expect((sent().body as { p_events: object[] }).p_events[0]).toMatchObject({
      occurredAt: '2026-12-02T14:40:00Z',
      clientOccurredAt: null,
    })
  })

  it('a request carrying a position succeeds, and nothing of it reaches the database, the answer or a log', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado'))
    body = {
      clientNow: '2026-12-02T15:00:00Z',
      ...POSITION,
      events: [{ ...ENTRY, ...POSITION, userId: 'otro' }],
    }

    const answer = await record(eventAs(UserRole.RESIDENT))

    expect(JSON.stringify(answer)).not.toMatch(POSITION_TRACE)
    expect(JSON.stringify(sent())).not.toMatch(POSITION_TRACE)
    const [only] = (sent().body as { p_events: object[] }).p_events
    expect(Object.keys(only ?? {}).sort()).toEqual([
      'accountId',
      'autoTime',
      'bootCount',
      'clientOccurredAt',
      'deviceId',
      'elapsedMs',
      'exitObserved',
      'id',
      'kind',
      'mocked',
      'occurredAt',
      'projectId',
      'radiusM',
    ])
    expect(logger.error).not.toHaveBeenCalled()
    for (const spy of Object.values(logs)) expect(spy).not.toHaveBeenCalled()
  })

  it('an unreadable entry is answered invalido in its place and the rest goes to the database', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado', 'tope_diario'))
    body = {
      events: [
        'basura',
        ENTRY,
        { ...ENTRY, id: ENTRY_2, kind: 'entrada' },
        { ...ENTRY, id: ENTRY_3, kind: 'salida' },
        { ...ENTRY, id: 'no-es-un-id' },
      ],
    }

    await expect(record(eventAs(UserRole.ADMIN))).resolves.toEqual({
      results: [
        { id: null, outcome: 'invalido' },
        { id: ENTRY_1, outcome: 'guardado' },
        { id: ENTRY_2, outcome: 'invalido' },
        { id: ENTRY_3, outcome: 'tope_diario' },
        { id: null, outcome: 'invalido' },
      ],
    })
    expect(
      (sent().body as { p_events: { id: string }[] }).p_events.map((entry) => entry.id),
    ).toEqual([ENTRY_1, ENTRY_3])
  })

  it('with nothing readable nothing is sent, and every entry is answered', async () => {
    body = { events: ['x', 3, { ...ENTRY, occurredAt: 'ayer' }] }

    await expect(record(eventAs(UserRole.QUALITY))).resolves.toEqual({
      results: [
        { id: null, outcome: 'invalido' },
        { id: null, outcome: 'invalido' },
        { id: ENTRY_1, outcome: 'invalido' },
      ],
    })
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('the same entries sent again are sent the same, and a retry is an outcome like any other', async () => {
    supabase.supabaseRequest
      .mockResolvedValueOnce(answered('guardado'))
      .mockResolvedValueOnce(answered('repetido'))
    body = { events: [ENTRY] }

    await expect(record(eventAs(UserRole.OM_TECHNICIAN))).resolves.toEqual({
      results: [{ id: ENTRY_1, outcome: 'guardado' }],
    })
    await expect(record(eventAs(UserRole.OM_TECHNICIAN))).resolves.toEqual({
      results: [{ id: ENTRY_1, outcome: 'repetido' }],
    })
    expect(supabase.supabaseRequest.mock.calls[1]?.[3]?.body).toEqual(
      supabase.supabaseRequest.mock.calls[0]?.[3]?.body,
    )
  })

  it('more than 50 entries, none, or a body that is not a batch are refused whole, before the database', async () => {
    for (const refused of [
      { events: Array.from({ length: 51 }, () => ENTRY) },
      { events: [] },
      { events: ENTRY },
      null,
      'x',
    ]) {
      body = refused
      expect(await statusOf(record(eventAs(UserRole.RESIDENT)))).toBe(400)
      expect(await messageOf(record(eventAs(UserRole.RESIDENT)))).toBe('Datos inválidos.')
    }
    body = { events: Array.from({ length: 50 }, () => ENTRY) }
    supabase.supabaseRequest.mockResolvedValue(
      answered(...Array.from({ length: 50 }, () => 'guardado')),
    )
    expect(await statusOf(record(eventAs(UserRole.RESIDENT)))).toBe(200)
  })

  it('every role of the app passes the guard; an unknown role or none does not, and nothing is sent', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado'))
    body = { events: [ENTRY] }
    for (const role of KNOWN_ROLES) {
      expect(await statusOf(record(eventAs(role)))).toBe(200)
    }
    supabase.supabaseRequest.mockClear()
    for (const role of ['invitado', 'robot_recordatorios', '']) {
      expect(await statusOf(Promise.resolve().then(() => record(eventAs(role))))).toBe(403)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('an answer of another shape is never passed on: «try again later» in the usual body, and logged', async () => {
    body = { events: [ENTRY] }
    for (const answer of [
      [],
      [{ ordinal: 1, id: null, outcome: 'quien_sabe' }],
      [{ ordinal: 2, id: null, outcome: 'guardado' }],
      null,
    ]) {
      supabase.supabaseRequest.mockResolvedValue(answer)
      vi.mocked(logger.error).mockClear()
      expect(await errorOf(record(eventAs(UserRole.RESIDENT)))).toEqual({
        statusCode: 500,
        data: {
          status: 'SERVER_ERROR',
          message: 'No pudimos guardar en este momento. Se reintentará.',
        },
      })
      expect(logger.error).toHaveBeenCalledWith('presence', expect.anything())
    }
  })

  it('the account that recorded each entry goes to the database to be checked, and its answer comes back', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado', 'cuenta_distinta'))
    const ACCOUNT = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
    body = {
      clientNow: '2026-12-02T15:00:00Z',
      events: [
        { ...ENTRY, accountId: ACCOUNT, occurredAt: '2026-12-02T09:40:00-0500' },
        { ...ENTRY, id: ENTRY_2, accountId: OTHER_FARM },
      ],
    }

    await expect(record(eventAs(UserRole.RESIDENT))).resolves.toEqual({
      results: [
        { id: ENTRY_1, outcome: 'guardado' },
        { id: ENTRY_2, outcome: 'cuenta_distinta' },
      ],
    })
    const sentEvents = (sent().body as { p_events: { accountId: string; occurredAt: string }[] })
      .p_events
    expect(sentEvents.map((entry) => entry.accountId)).toEqual([ACCOUNT, OTHER_FARM])
    // An offset written without a colon reaches the database in the standard form.
    expect(sentEvents[0]?.occurredAt).toBe('2026-12-02T09:40:00-05:00')
  })

  it('whether a departure was seen goes to the database as the phone said it, or empty when it did not', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado', 'guardado', 'guardado'))
    body = {
      events: [
        { ...ENTRY, kind: 'salida', exitObserved: true },
        { ...ENTRY, id: ENTRY_2, kind: 'salida', exitObserved: false },
        { ...ENTRY, id: ENTRY_3, kind: 'salida' },
      ],
    }

    await record(eventAs(UserRole.OM_TECHNICIAN))
    expect(
      (sent().body as { p_events: { exitObserved: boolean | null }[] }).p_events.map(
        (entry) => entry.exitObserved,
      ),
    ).toEqual([true, false, null])
  })

  it('an account that cannot be read makes its entry unreadable, before the database', async () => {
    supabase.supabaseRequest.mockResolvedValue(answered('guardado'))
    body = {
      events: [
        { ...ENTRY, accountId: 'Otto' },
        { ...ENTRY, id: ENTRY_2 },
      ],
    }

    await expect(record(eventAs(UserRole.RESIDENT))).resolves.toEqual({
      results: [
        { id: ENTRY_1, outcome: 'invalido' },
        { id: ENTRY_2, outcome: 'guardado' },
      ],
    })
    expect(
      (sent().body as { p_events: { id: string }[] }).p_events.map((entry) => entry.id),
    ).toEqual([ENTRY_2])
  })

  describe('when the database fails', () => {
    it('a grant missing in the database is never «this account records nothing»: retryable, and logged', async () => {
      refuseWith(403, 'permission denied for function om_try_timestamptz')
      body = { events: [ENTRY] }

      expect(await errorOf(record(eventAs(UserRole.RESIDENT)))).toEqual({
        statusCode: 500,
        data: {
          status: 'SERVER_ERROR',
          message: 'No pudimos guardar en este momento. Se reintentará.',
        },
      })
      expect(logger.error).toHaveBeenCalledWith('presence', expect.any(FetchError))
    })

    it('a read-only database (405), a timeout or a conflict is left to the transport, which logs it and answers by status', async () => {
      const tolerated: boolean[] = []
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        for (const status of [405, 408, 409, 500, 503]) {
          const err = Object.assign(new FetchError('down'), {
            response: { status },
            data: { message: 'cannot execute INSERT in a read-only transaction' },
          })
          tolerated.push(request?.tolerate?.(err) ?? false)
        }
        throw new FetchError('down')
      })
      body = { events: [ENTRY] }

      await expect(record(eventAs(UserRole.RESIDENT))).rejects.toBeInstanceOf(FetchError)
      expect(tolerated).toEqual([false, false, false, false, false])
    })
  })

  describe('when the database refuses', () => {
    it('a refused account is FORBIDDEN, in words of the entries, and logged: the server and the database disagree', async () => {
      refuseWith(403, 'Esta cuenta no registra ingresos.')
      body = { events: [ENTRY] }

      expect(await statusOf(record(eventAs(UserRole.RESIDENT)))).toBe(403)
      const message = await messageOf(record(eventAs(UserRole.RESIDENT)))
      expect(message).toBe('Esta cuenta no registra ingresos a las minigranjas.')
      expect(message).not.toMatch(/reporte|proyecto|ubicaci/i)
      expect(logger.error).toHaveBeenCalledWith('presence', expect.any(FetchError))
    })

    it('a 400 is the server and the database disagreeing: retryable, and logged', async () => {
      refuseWith(400, 'Se esperaban hasta 50 ingresos.')
      body = { events: [ENTRY] }

      expect(await statusOf(record(eventAs(UserRole.RESIDENT)))).toBe(500)
      expect(await messageOf(record(eventAs(UserRole.RESIDENT)))).toBe(
        'No pudimos guardar en este momento. Se reintentará.',
      )
      expect(logger.error).toHaveBeenCalledWith('presence', expect.any(FetchError))
    })

    it('anything else is not a refusal: the batch stays queued on the phone', async () => {
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('down'), { response: { status: 503 } })
        if (request?.tolerate?.(err)) return null
        throw err
      })
      body = { events: [ENTRY] }

      await expect(record(eventAs(UserRole.RESIDENT))).rejects.toBeInstanceOf(FetchError)
    })
  })
})

const farmRow = (extra: Record<string, unknown> = {}) => ({
  id: FARM,
  code: '0054',
  name: 'Magangué Occidente',
  latitude: 9.24,
  longitude: -74.75,
  radius_m: 300,
  ...extra,
})

describe('GET /api/presence/farms', () => {
  it('answers the farms with their points and radii, the name only where the database gives it, with a version', async () => {
    supabase.supabaseRequest.mockResolvedValue([
      farmRow(),
      farmRow({
        id: OTHER_FARM,
        code: '0071',
        name: null,
        latitude: 9.5,
        longitude: -75.1,
        radius_m: 450,
      }),
    ])

    const event = eventAs(UserRole.RESIDENT)
    const answer = await farms(event)

    expect(event.context.requirePermission).toHaveBeenCalledWith('presence:write')
    expect(sent()).toEqual({ path: '/rpc/presence_farms', body: {} })
    expect(answer).toEqual([
      {
        id: FARM,
        code: '0054',
        name: 'Magangué Occidente',
        site: { latitude: 9.24, longitude: -74.75 },
        radiusM: 300,
      },
      {
        id: OTHER_FARM,
        code: '0071',
        name: null,
        site: { latitude: 9.5, longitude: -75.1 },
        radiusM: 450,
      },
    ])
    expect(headers.sent).toEqual({
      ETag: expect.stringMatching(/^"[0-9a-f]{64}"$/),
      'Cache-Control': 'private, no-cache',
      Vary: 'Authorization, Cookie',
    })
  })

  it('a phone that already has this version gets 304 and no catalog; a changed catalog is a new version', async () => {
    supabase.supabaseRequest.mockResolvedValue([farmRow()])
    await farms(eventAs(UserRole.RESIDENT))
    const etag = headers.sent.ETag ?? ''

    headers.asked['if-none-match'] = etag
    const event = eventAs(UserRole.RESIDENT)
    await expect(farms(event)).resolves.toBeNull()
    expect(setResponseStatus).toHaveBeenCalledWith(event, 304)
    setResponseStatus.mockClear()

    headers.asked['if-none-match'] = `"${'b'.repeat(64)}", W/${etag}`
    await expect(farms(eventAs(UserRole.RESIDENT))).resolves.toBeNull()
    setResponseStatus.mockClear()

    supabase.supabaseRequest.mockResolvedValue([farmRow({ radius_m: 350 })])
    headers.asked['if-none-match'] = etag
    await expect(farms(eventAs(UserRole.RESIDENT))).resolves.toHaveLength(1)
    expect(headers.sent.ETag).not.toBe(etag)
    expect(setResponseStatus).not.toHaveBeenCalled()
  })

  it('an empty catalog is an empty list', async () => {
    supabase.supabaseRequest.mockResolvedValue([])
    await expect(farms(eventAs(UserRole.OM_TECHNICIAN))).resolves.toEqual([])
  })

  it('a person the record is not for (no terms that cover it: an SST, a storekeeper, a resident) gets an empty list with its version, never an error', async () => {
    for (const role of [UserRole.SAFETY_OFFICER, UserRole.STOREKEEPER, UserRole.RESIDENT]) {
      // The database answers nothing to whoever the record is not for (`presence_farms()`).
      supabase.supabaseRequest.mockResolvedValue([])
      const event = eventAs(role)
      await expect(farms(event)).resolves.toEqual([])
      expect(setResponseStatus).not.toHaveBeenCalled()
      expect(headers.sent.ETag).toMatch(/^"[0-9a-f]{64}"$/)
    }
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('every role of the app passes the guard; an unknown role or none does not', async () => {
    supabase.supabaseRequest.mockResolvedValue([])
    for (const role of KNOWN_ROLES) {
      expect(await statusOf(farms(eventAs(role)))).toBe(200)
    }
    supabase.supabaseRequest.mockClear()
    for (const role of ['invitado', 'robot_recordatorios', '']) {
      expect(await statusOf(Promise.resolve().then(() => farms(eventAs(role))))).toBe(403)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('a refused account is FORBIDDEN, never a crash', async () => {
    refuseWith(403, 'Esta cuenta no registra ingresos.')
    expect(await statusOf(farms(eventAs(UserRole.RESIDENT)))).toBe(403)
    expect(await messageOf(farms(eventAs(UserRole.RESIDENT)))).toBe(
      'Esta cuenta no registra ingresos a las minigranjas.',
    )
  })

  it('refuses an answer of another shape, a farm without a point included: «try again later», logged', async () => {
    for (const answer of [[farmRow({ latitude: null })], [farmRow({ id: 'no' })], { farms: [] }]) {
      supabase.supabaseRequest.mockResolvedValue(answer)
      vi.mocked(logger.error).mockClear()
      expect(await errorOf(farms(eventAs(UserRole.RESIDENT)))).toEqual({
        statusCode: 500,
        data: {
          status: 'SERVER_ERROR',
          message: 'No pudimos traer las minigranjas en este momento. Se reintentará.',
        },
      })
      expect(logger.error).toHaveBeenCalledWith('presence', expect.anything())
    }
  })

  it('a grant missing in the database is «try again later», never FORBIDDEN', async () => {
    refuseWith(403, 'permission denied for function om_effective_point')
    expect(await statusOf(farms(eventAs(UserRole.RESIDENT)))).toBe(500)
  })
})
