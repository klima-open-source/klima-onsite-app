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
import close from './[id]/close.post'
import fixes from './[id]/fixes.post'
import farms from './farms.get'
import open from './index.post'

// What the visit endpoints send to the database and answer. The database is a stand-in (its
// side is `supabase/tests/access.sql`): which function each request ends in, with exactly
// what, and what the server answers on its own, are the real ones.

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
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers.asked[name.toLowerCase()])

const VISIT = '6a3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e'
const FARM = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const OTHER_FARM = '3c4d5e6f-7081-4923-8b4c-5d6e7f809102'
const FIX_1 = '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const FIX_2 = '7b4d3e2f-1a0b-4c9d-8e8f-7a6b5c4d3e2f'
const DEVICE = '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b'
const HASH = 'a'.repeat(64)

/** What the phone must never send and the server must never keep. */
const POSITION = {
  latitude: 9.51234,
  longitude: -74.49876,
  accuracyM: 12.5,
  accuracy: 12.5,
  distanceM: 41.7,
  location: { latitude: 9.51234, longitude: -74.49876 },
}
const POSITION_TRACE = /9\.51234|74\.49876|12\.5|41\.7|latitude|longitude|accuracy|distance|location/i

function technician(role = UserRole.OM_TECHNICIAN): User {
  return {
    id: `${role}-id`,
    email: `${role}@x.test`,
    name: null,
    role,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function eventAs(role: UserRole, id?: string) {
  const requirePermission = vi.fn((permission: Permission) => {
    if (!hasPermission(ROLE_PERMISSIONS, role, permission)) {
      throw createError({ statusCode: 403, statusMessage: 'denied' })
    }
  })
  return {
    context: {
      requirePermission,
      user: technician(role),
      accessToken: 'token',
      params: id === undefined ? {} : { id },
    },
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
  vi.spyOn(logger, 'error').mockClear().mockImplementation(() => '')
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

const OPEN = {
  id: VISIT,
  projectId: FARM,
  openedAt: '2026-12-02T14:59:00Z',
  clientNow: '2026-12-02T15:00:00Z',
  platform: 'android',
  appVersion: '1.2.3',
  deviceId: DEVICE,
}

describe('POST /api/visits', () => {
  it('opening corrects the time with clientNow and keeps what the phone said', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    // The phone's clock is 10 minutes behind the server's: its tap at 14:49 was really 14:59.
    body = { ...OPEN, openedAt: '2026-12-02T14:49:00Z', clientNow: '2026-12-02T14:50:00Z' }

    const event = eventAs(UserRole.OM_TECHNICIAN)
    await expect(open(event)).resolves.toBeNull()

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(sent()).toEqual({
      path: '/rpc/open_visit',
      body: {
        p_visit: {
          id: VISIT,
          projectId: FARM,
          openedAt: '2026-12-02T14:59:00.000Z',
          clientOpenedAt: '2026-12-02T14:49:00Z',
          platform: 'android',
          appVersion: '1.2.3',
          deviceId: DEVICE,
        },
      },
    })
  })

  it('a clock that is nearly right leaves the time alone, and no clock leaves it too', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { ...OPEN, openedAt: '2026-12-02T14:58:00Z', clientNow: '2026-12-02T14:58:30Z' }
    await open(eventAs(UserRole.OM_TECHNICIAN))
    expect(sent().body).toMatchObject({ p_visit: { openedAt: '2026-12-02T14:58:00Z', clientOpenedAt: null } })

    supabase.supabaseRequest.mockClear()
    const { clientNow: _clientNow, ...withoutClock } = OPEN
    body = withoutClock
    await open(eventAs(UserRole.OM_TECHNICIAN))
    expect(sent().body).toMatchObject({ p_visit: { openedAt: '2026-12-02T14:59:00Z', clientOpenedAt: null } })
  })

  it('a phone id, a version or a clock that cannot be read never refuse the visit', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { ...OPEN, deviceId: { lat: 9.5 }, appVersion: '9.51,-74.49', clientNow: 'ayer' }

    expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(200)
    expect(sent().body).toEqual({
      p_visit: {
        id: VISIT,
        projectId: FARM,
        openedAt: '2026-12-02T14:59:00Z',
        clientOpenedAt: null,
        platform: 'android',
        appVersion: null,
        deviceId: null,
      },
    })
  })

  it('a request carrying a position succeeds, and nothing of it reaches the database, the answer or a log', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { ...OPEN, ...POSITION }

    const answer = await open(eventAs(UserRole.OM_TECHNICIAN))

    expect(answer).toBeNull()
    expect(JSON.stringify(sent())).not.toMatch(POSITION_TRACE)
    expect(Object.keys((sent().body as { p_visit: object }).p_visit).sort()).toEqual([
      'appVersion', 'clientOpenedAt', 'deviceId', 'id', 'openedAt', 'platform', 'projectId',
    ])
    expect(logger.error).not.toHaveBeenCalled()
    for (const spy of Object.values(logs)) expect(spy).not.toHaveBeenCalled()
  })

  it('the same visit sent again is one more call that answers the same', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = OPEN

    expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(200)
    expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(200)
    expect(supabase.supabaseRequest).toHaveBeenCalledTimes(2)
    expect(supabase.supabaseRequest.mock.calls[1]?.[3]?.body).toEqual(supabase.supabaseRequest.mock.calls[0]?.[3]?.body)
  })

  it('refuses a malformed id or a platform outside the three before the database', async () => {
    for (const bad of [{ id: 'x' }, { projectId: '9.5,-74.5' }, { platform: 'windows' }, { openedAt: 'ayer' }]) {
      body = { ...OPEN, ...bad }
      expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(400)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('is for technicians: nobody else passes the guard', async () => {
    body = OPEN
    for (const role of [UserRole.RESIDENT, UserRole.ADMIN, UserRole.QUALITY, UserRole.COORDINATOR]) {
      expect(await statusOf(open(eventAs(role)))).toBe(403)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  describe('when the database refuses', () => {
    const refuseWith = (status: number, message: string) =>
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('refused'), { response: { status }, data: { message } })
        if (request?.tolerate?.(err)) return null
        throw err
      })

    it.each([
      [403, 'No eres técnico de O&M.', 403, 'Esta cuenta no es de técnico de O&M.'],
      [403, 'Falta aceptar los términos.', 403, 'Acepta los términos para abrir visitas.'],
      [403, 'No puedes abrir visitas.', 403, 'No puedes abrir esa visita.'],
      [400, 'Esa visita es demasiado antigua.', 400, 'Esa visita tiene más de 15 días y ya no se puede registrar.'],
      [400, 'Esa granja no existe o no se puede visitar.', 400, 'Esa granja no existe o no se puede visitar.'],
      [400, 'Esa visita ya existe con otros datos.', 400, 'Esa visita ya se registró en otra granja.'],
      [400, 'Los datos de la visita no son válidos.', 400, 'Los datos de la visita no son válidos.'],
    ])('a refused access is %i and says it in words of the visit: %s', async (status, raw, answered, message) => {
      refuseWith(status, raw)
      body = OPEN

      const event = eventAs(UserRole.OM_TECHNICIAN)
      expect(await statusOf(open(event))).toBe(answered)
      expect(await messageOf(open(event))).toBe(message)
      expect(message).not.toMatch(/reporte|informe/i)
    })

    it('a refusal the table has no words for is logged, never raw text: a 403 stays a refusal', async () => {
      refuseWith(403, 'permission denied for table om_visits')
      body = OPEN

      expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(403)
      expect(await messageOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe('No puedes hacer eso con esta visita.')
      expect(logger.error).toHaveBeenCalledWith('visits', expect.any(FetchError))
    })

    it('a 400 nobody foresaw is not final: retryable, and logged', async () => {
      refuseWith(400, 'invalid input syntax for type uuid')
      body = OPEN

      expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(500)
      expect(await messageOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe('No pudimos guardar en este momento. Se reintentará.')
      expect(logger.error).toHaveBeenCalledWith('visits', expect.any(FetchError))
    })

    it('a message that is a property of every object is not a known refusal', async () => {
      refuseWith(400, 'toString')
      body = OPEN
      expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(500)
      refuseWith(400, '__proto__')
      expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(500)
    })

    it('a known refusal is not logged', async () => {
      refuseWith(403, 'Falta aceptar los términos.')
      body = OPEN
      expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(403)
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('anything else is not a refusal: the visit stays queued on the phone', async () => {
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('down'), { response: { status: 503 } })
        if (request?.tolerate?.(err)) return null
        throw err
      })
      body = OPEN

      await expect(open(eventAs(UserRole.OM_TECHNICIAN))).rejects.toBeInstanceOf(FetchError)
    })
  })
})

const FIX = {
  id: FIX_1,
  kind: 'apertura',
  status: 'ok',
  capturedAt: '2026-12-02T14:49:00Z',
  place: 'en_granja',
  otherProjectId: null,
  radiusM: 300,
  mocked: false,
  elapsedMs: 120000,
  bootCount: 7,
  autoTime: true,
}

/** What the database answers for readings: one row. */
const outcome = (stored: number, dropped = 0, unknown_farms = 0) => [{ stored, dropped, unknown_farms }]

describe('POST /api/visits/[id]/fixes', () => {
  it('each reading is corrected with the same clientNow', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(2))
    // The phone is 10 minutes behind: every time it says is moved forward by the same ten.
    body = {
      clientNow: '2026-12-02T14:50:00Z',
      fixes: [
        FIX,
        { ...FIX, id: FIX_2, kind: 'durante', capturedAt: '2026-12-02T14:40:00Z', place: 'otra_granja', otherProjectId: OTHER_FARM },
      ],
    }

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(fixes(event)).resolves.toEqual({ stored: 2, dropped: 0, unknownFarms: 0 })

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(sent()).toEqual({
      path: '/rpc/record_visit_fixes',
      body: {
        p_visit_id: VISIT,
        p_fixes: [
          {
            id: FIX_1, kind: 'apertura', status: 'ok', capturedAt: '2026-12-02T14:59:00.000Z',
            clientCapturedAt: '2026-12-02T14:49:00Z', place: 'en_granja', otherProjectId: null,
            radiusM: 300, mocked: false, elapsedMs: 120000, bootCount: 7, autoTime: true,
          },
          {
            id: FIX_2, kind: 'durante', status: 'ok', capturedAt: '2026-12-02T14:50:00.000Z',
            clientCapturedAt: '2026-12-02T14:40:00Z', place: 'otra_granja', otherProjectId: OTHER_FARM,
            radiusM: 300, mocked: false, elapsedMs: 120000, bootCount: 7, autoTime: true,
          },
        ],
      },
    })
  })

  it('answers what was stored, dropped and counted as an unknown farm', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(1, 2, 1))
    body = { fixes: [FIX] }

    await expect(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))).resolves.toEqual({
      stored: 1,
      dropped: 2,
      unknownFarms: 1,
    })
  })

  it('readings that carry a position succeed, and nothing of it reaches the database, the answer or a log', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(1))
    body = { clientNow: '2026-12-02T15:00:00Z', ...POSITION, fixes: [{ ...FIX, ...POSITION }] }

    const answer = await fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))

    expect(JSON.stringify(answer)).not.toMatch(POSITION_TRACE)
    expect(JSON.stringify(sent())).not.toMatch(POSITION_TRACE)
    const [only] = (sent().body as { p_fixes: object[] }).p_fixes
    expect(Object.keys(only ?? {}).sort()).toEqual([
      'autoTime', 'bootCount', 'capturedAt', 'clientCapturedAt', 'elapsedMs', 'id', 'kind', 'mocked',
      'otherProjectId', 'place', 'radiusM', 'status',
    ])
    expect(logger.error).not.toHaveBeenCalled()
    for (const spy of Object.values(logs)) expect(spy).not.toHaveBeenCalled()
  })

  it('a hole is a reading too: no permission, nothing else asked', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(1))
    body = { fixes: [{ id: FIX_1, kind: 'durante', status: 'sin_permiso', capturedAt: '2026-12-02T14:55:00Z', place: 'sin_ubicacion' }] }

    expect(await statusOf(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect((sent().body as { p_fixes: object[] }).p_fixes[0]).toMatchObject({
      status: 'sin_permiso', place: 'sin_ubicacion', radiusM: null, otherProjectId: null, mocked: null,
    })
  })

  it('the same readings sent again are sent the same and answer success', async () => {
    supabase.supabaseRequest.mockResolvedValueOnce(outcome(1)).mockResolvedValueOnce(outcome(0))
    body = { fixes: [FIX] }

    await expect(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))).resolves.toEqual({ stored: 1, dropped: 0, unknownFarms: 0 })
    await expect(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))).resolves.toEqual({ stored: 0, dropped: 0, unknownFarms: 0 })
    expect(supabase.supabaseRequest.mock.calls[1]?.[3]?.body).toEqual(supabase.supabaseRequest.mock.calls[0]?.[3]?.body)
  })

  it('more than 50 readings, none, or a malformed visit id are refused before the database', async () => {
    body = { fixes: Array.from({ length: 51 }, () => FIX) }
    expect(await statusOf(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    expect(await messageOf(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe('Datos inválidos.')
    body = { fixes: [] }
    expect(await statusOf(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    body = { fixes: [FIX] }
    expect(await statusOf(fixes(eventAs(UserRole.OM_TECHNICIAN, 'no-es-un-id')))).toBe(400)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('a refused access is FORBIDDEN, never a crash', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), {
        response: { status: 403 },
        data: { message: 'No puedes agregar lecturas a esa visita.' },
      })
      if (request?.tolerate?.(err)) return null
      throw err
    })
    body = { fixes: [FIX] }

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    expect(await statusOf(fixes(event))).toBe(403)
    const message = await messageOf(fixes(event))
    expect(message).toBe('No se pudo guardar. Solo quien abrió la visita puede agregarle datos, y hasta 15 días después.')
    expect(message).not.toMatch(/lectura|lugar|ubicaci/i)
  })

  it('one unreadable reading among good ones is dropped and counted; the rest are stored', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(2, 1, 0))
    body = {
      fixes: [FIX, 'basura', { ...FIX, id: FIX_2, kind: 'inventada' }, { ...FIX, id: OTHER_FARM, kind: 'durante' }],
    }

    // Two unreadable by the server, one more dropped by the database.
    await expect(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))).resolves.toEqual({ stored: 2, dropped: 3, unknownFarms: 0 })
    expect((sent().body as { p_fixes: { id: string }[] }).p_fixes.map((f) => f.id)).toEqual([FIX_1, OTHER_FARM])
  })

  it('with none readable the database is still asked, so the author is still checked', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(0))
    body = { fixes: ['x', 3] }

    await expect(fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))).resolves.toEqual({ stored: 0, dropped: 2, unknownFarms: 0 })
    expect(sent().body).toEqual({ p_visit_id: VISIT, p_fixes: [] })
  })

  it('a status or a place that is not ours is read as the database reads it', async () => {
    supabase.supabaseRequest.mockResolvedValue(outcome(1))
    body = { fixes: [{ ...FIX, status: 'roto', place: 'lejos' }] }

    await fixes(eventAs(UserRole.OM_TECHNICIAN, VISIT))
    expect((sent().body as { p_fixes: object[] }).p_fixes[0]).toMatchObject({ status: 'sin_lectura', place: 'sin_ubicacion' })
  })
})

describe('POST /api/visits/[id]/close', () => {
  it('closing sends the corrected time and the phone\'s', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { closedAt: '2026-12-02T14:40:00Z', clientNow: '2026-12-02T14:50:00Z', ...POSITION }

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(close(event)).resolves.toBeNull()

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(sent()).toEqual({
      path: '/rpc/close_visit',
      body: {
        p_visit_id: VISIT,
        p_closed_at: '2026-12-02T14:50:00.000Z',
        p_client_closed_at: '2026-12-02T14:40:00Z',
      },
    })
    expect(JSON.stringify(sent())).not.toMatch(POSITION_TRACE)
    for (const spy of Object.values(logs)) expect(spy).not.toHaveBeenCalled()
  })

  it('a time that cannot be read closes at the database\'s own now', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    for (const bad of [{ closedAt: 'ayer' }, {}, { closedAt: 12 }]) {
      supabase.supabaseRequest.mockClear()
      body = bad
      expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
      expect(sent().body).toEqual({ p_visit_id: VISIT, p_closed_at: null, p_client_closed_at: null })
    }
  })

  it('a clock that is right, or missing, sends no claim and closes just the same', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { closedAt: '2026-12-02T14:59:00Z' }

    expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(sent().body).toEqual({ p_visit_id: VISIT, p_closed_at: '2026-12-02T14:59:00Z', p_client_closed_at: null })
  })

  it('closing again is one more call that answers the same', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { closedAt: '2026-12-02T14:59:00Z' }

    expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(supabase.supabaseRequest).toHaveBeenCalledTimes(2)
  })

  it('says who may close, and the 15 days, in words of the visit', async () => {
    const refuseWith = (status: number, message: string) =>
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('refused'), { response: { status }, data: { message } })
        if (request?.tolerate?.(err)) return null
        throw err
      })
    body = { closedAt: '2026-12-02T14:59:00Z' }

    refuseWith(403, 'No puedes cerrar esa visita.')
    expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(403)
    expect(await messageOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe('Solo quien abrió la visita puede cerrarla.')

    refuseWith(400, 'Esa visita ya no admite cierre.')
    expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    expect(await messageOf(close(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe('Esa visita tiene más de 15 días y ya no admite cierre.')
  })

  it('refuses a malformed visit id before the database', async () => {
    body = { closedAt: '2026-12-02T14:59:00Z' }
    expect(await statusOf(close(eventAs(UserRole.OM_TECHNICIAN, '1')))).toBe(400)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })
})

const farmRow = (extra: Record<string, unknown> = {}) => ({
  id: FARM,
  code: 'F100',
  name: 'Granja uno',
  region: 'santander',
  in_operation: true,
  under_construction: false,
  latitude: 9.5,
  longitude: -74.5,
  radius_m: 300,
  in_my_regions: true,
  ...extra,
})

describe('GET /api/visits/farms', () => {
  it('farms answer from the database alone, with a version', async () => {
    supabase.supabaseRequest.mockResolvedValue([
      { catalog_hash: HASH, farms: [farmRow(), farmRow({ id: OTHER_FARM, code: 'F200', name: 'Sin punto', region: null, latitude: null, longitude: null })] },
    ])

    const event = eventAs(UserRole.OM_TECHNICIAN)
    const answer = await farms(event)

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(sent()).toEqual({ path: '/rpc/fetch_visitable_farms', body: {} })
    expect(answer).toEqual([
      {
        id: FARM, code: 'F100', name: 'Granja uno', region: 'santander', inOperation: true,
        underConstruction: false, site: { latitude: 9.5, longitude: -74.5 }, radiusM: 300, inMyRegions: true,
      },
      {
        id: OTHER_FARM, code: 'F200', name: 'Sin punto', region: null, inOperation: true,
        underConstruction: false, site: null, radiusM: 300, inMyRegions: true,
      },
    ])
    expect(headers.sent).toEqual({
      ETag: `"${HASH}"`,
      'Cache-Control': 'private, no-cache',
      Vary: 'Authorization, Cookie',
    })
  })

  it('a phone that already has this version gets 304 and no catalog', async () => {
    supabase.supabaseRequest.mockResolvedValue([{ catalog_hash: HASH, farms: [farmRow()] }])
    headers.asked['if-none-match'] = `"${HASH}"`

    const event = eventAs(UserRole.OM_TECHNICIAN)
    await expect(farms(event)).resolves.toBeNull()
    expect(setResponseStatus).toHaveBeenCalledWith(event, 304)
    setResponseStatus.mockClear()

    headers.asked['if-none-match'] = `"${'b'.repeat(64)}", W/"${HASH}"`
    await expect(farms(eventAs(UserRole.OM_TECHNICIAN))).resolves.toBeNull()

    setResponseStatus.mockClear()
    headers.asked['if-none-match'] = `"${'b'.repeat(64)}"`
    await expect(farms(eventAs(UserRole.OM_TECHNICIAN))).resolves.toHaveLength(1)
    expect(setResponseStatus).not.toHaveBeenCalled()
  })

  it('an empty catalog is an empty list', async () => {
    supabase.supabaseRequest.mockResolvedValue([{ catalog_hash: HASH, farms: [] }])
    await expect(farms(eventAs(UserRole.OM_TECHNICIAN))).resolves.toEqual([])
  })

  it('is for technicians: nobody else passes the guard', async () => {
    for (const role of [UserRole.RESIDENT, UserRole.ADMIN, UserRole.QUALITY]) {
      expect(await statusOf(Promise.resolve().then(() => farms(eventAs(role))))).toBe(403)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('a refused access is FORBIDDEN, never a crash', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), { response: { status: 403 }, data: { message: 'No eres técnico de O&M.' } })
      if (request?.tolerate?.(err)) return null
      throw err
    })

    const event = eventAs(UserRole.OM_TECHNICIAN)
    expect(await statusOf(farms(event))).toBe(403)
    expect(await messageOf(farms(event))).toBe('Esta cuenta no es de técnico de O&M.')
  })

  it('refuses an answer of another shape instead of passing it on', async () => {
    supabase.supabaseRequest.mockResolvedValue([{ catalog_hash: 'no', farms: [] }])
    await expect(farms(eventAs(UserRole.OM_TECHNICIAN))).rejects.toThrow()
  })
})
