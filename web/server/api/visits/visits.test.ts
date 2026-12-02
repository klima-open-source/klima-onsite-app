import type { H3Event } from 'h3'
import type { Permission } from '~/config/permissions'
import type { User } from '~/types/user'
import type * as Supabase from '~~/server/utils/supabase'
import type * as PublishVisit from '~~/server/utils/publish-visit'
import type * as VisitAlerts from '~~/server/utils/visit-alerts'
import type * as VisitReview from '~~/server/utils/visit-review'
import { createHash } from 'node:crypto'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { logger } from '~/core/logger'
import { hasPermission } from '~/core/permissions'
import { UserRole } from '~/types/user'
import { SupabaseApi } from '~~/server/utils/supabase'
import { VisitPublishOutcome } from '~~/server/utils/publish-visit'
import { PHOTO_WITH_GPS } from '~~/server/utils/fixtures/photo-with-gps'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
import close from './[id]/close.post'
import fixes from './[id]/fixes.post'
import media from './[id]/media.post'
import publish from './[id]/publish.post'
import review from './[id]/review.post'
import text from './[id]/text.put'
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

const publishVisit = vi.hoisted(() => ({ publishVisit: vi.fn<typeof PublishVisit.publishVisit>() }))
vi.mock('~~/server/utils/publish-visit', async (importOriginal) => ({
  ...(await importOriginal<typeof PublishVisit>()),
  ...publishVisit,
}))

const visitReview = vi.hoisted(() => ({ reviewVisit: vi.fn<typeof VisitReview.reviewVisit>() }))
vi.mock('~~/server/utils/visit-review', () => visitReview)

const visitAlerts = vi.hoisted(() => ({ checkVisitAlerts: vi.fn<typeof VisitAlerts.checkVisitAlerts>() }))
vi.mock('~~/server/utils/visit-alerts', () => visitAlerts)

let body: unknown = null
vi.stubGlobal('readBody', async () => body)
interface Part {
  name: string
  data: Buffer
  type?: string
}
let parts: Part[] = []
vi.stubGlobal('readMultipartFormData', async () => parts)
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
    // What runs after the answer (the alerts): handed to the platform, never awaited by the handler.
    waitUntil: vi.fn(),
  } as unknown as H3Event & {
    context: { requirePermission: typeof requirePermission }
    waitUntil: ReturnType<typeof vi.fn<(promise: Promise<unknown>) => void>>
  }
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
  parts = []
  visitReview.reviewVisit.mockReset()
  publishVisit.publishVisit.mockReset()
  visitAlerts.checkVisitAlerts.mockReset().mockResolvedValue()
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

  it('the technician\'s request answers at once: the alerts are handed to the platform, after the visit is saved', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    // Alerts that never finish: the answer does not wait for them.
    const pending = new Promise<void>(() => undefined)
    visitAlerts.checkVisitAlerts.mockReturnValue(pending)
    body = OPEN

    const event = eventAs(UserRole.OM_TECHNICIAN)
    await expect(open(event)).resolves.toBeNull()

    expect(sent().path).toBe('/rpc/open_visit')
    expect(visitAlerts.checkVisitAlerts).toHaveBeenCalledWith(event, VISIT)
    expect(event.waitUntil).toHaveBeenCalledTimes(1)
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('evaluation errors never fail the request', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    visitAlerts.checkVisitAlerts.mockRejectedValue(new Error('base caída'))
    body = OPEN

    const event = eventAs(UserRole.OM_TECHNICIAN)
    await expect(open(event)).resolves.toBeNull()
    await expect(event.waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined()
  })

  it('a refused opening evaluates nothing', async () => {
    supabase.supabaseRequest.mockRejectedValue(createError({ statusCode: 403, statusMessage: 'denied' }))
    body = OPEN

    expect(await statusOf(open(eventAs(UserRole.OM_TECHNICIAN)))).toBe(403)
    expect(visitAlerts.checkVisitAlerts).not.toHaveBeenCalled()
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

// ─── The report of the visit ─────────────────────────────────────────────────

const MEDIA_ID = '8c5e4f3a-2b1c-4d0e-9f9a-8b7c6d5e4f3a'
const TEXT_ID = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

const field = (name: string, value: string): Part => ({ name, data: Buffer.from(value) })
const file = (data: Uint8Array, type: string): Part => ({ name: 'file', data: Buffer.from(data), type })

/** An upload as the phone makes it: the fields, then the file. */
function upload(fileOf: Part, fields: Record<string, string> = {}): Part[] {
  return [field('id', MEDIA_ID), field('kind', fileOf.type?.startsWith('audio') ? 'audio' : 'foto'), ...Object.entries(fields).map(([name, value]) => field(name, value)), fileOf]
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** A voice note as Android records it: it begins as a WebM does, and nothing is read of the rest. */
const VOICE_BYTES = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])
const VOICE = file(VOICE_BYTES, 'audio/webm;codecs=opus')
const PHOTO = file(PHOTO_WITH_GPS, 'image/jpeg')
/** How many bytes the server stores of that photo: what is left after the strip. */
const strippedLength = () => stripPhotoMetadata(PHOTO_WITH_GPS)?.length

/** What the request ended in, call by call: which API, which path, and what it carried. */
function calls() {
  return supabase.supabaseRequest.mock.calls.map(([, api, path, request]) => ({ api, path, request }))
}

/** Storage and the database as they answer when nothing is wrong. */
function allWell() {
  supabase.supabaseRequest.mockResolvedValue(null)
}

describe('POST /api/visits/[id]/media', () => {
  it('stores a voice note in the visit\'s own folder and records it, with the time corrected', async () => {
    allWell()
    // The phone is 10 minutes behind: its 14:40 was really 14:50.
    parts = upload(VOICE, { capturedAt: '2026-12-02T14:40:00Z', clientNow: '2026-12-02T14:50:00Z', durationS: '42' })

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(media(event)).resolves.toBeNull()

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    const [storage, record] = calls()
    expect(storage?.path).toBe(`/object/visit-media/${VISIT}/${MEDIA_ID}.webm`)
    expect(storage?.request?.headers).toEqual({ 'Content-Type': 'audio/webm' })
    expect(record?.path).toBe('/rpc/record_visit_media')
    expect(record?.request?.body).toEqual({
      p_media: {
        id: MEDIA_ID,
        visitId: VISIT,
        kind: 'audio',
        storagePath: `${VISIT}/${MEDIA_ID}.webm`,
        mime: 'audio/webm',
        // What the server measured of the bytes it stored: the phone never sends these.
        contentSha256: sha256(VOICE_BYTES),
        byteSize: 8,
        durationS: 42,
        capturedAt: '2026-12-02T14:50:00.000Z',
        clientCapturedAt: '2026-12-02T14:40:00Z',
      },
    })
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('a photo with GPS in its EXIF reaches storage without it, and without any other metadata', async () => {
    allWell()
    parts = upload(PHOTO)

    await media(eventAs(UserRole.OM_TECHNICIAN, VISIT))

    const [storage, record] = calls()
    expect(storage?.path).toBe(`/object/visit-media/${VISIT}/${MEDIA_ID}.jpg`)
    const stored = new Uint8Array(await (storage?.request?.body as Blob).arrayBuffer())
    const asText = new TextDecoder('latin1').decode(stored)
    expect(new TextDecoder('latin1').decode(PHOTO_WITH_GPS)).toContain('SM-A546E')
    expect(asText).not.toMatch(/SM-A546E|Samsung|2026:12:02/)
    // The one EXIF block left is the orientation's: Exif header, big-endian TIFF, one entry.
    const exif = asText.indexOf('Exif\0\0')
    expect(exif).toBeGreaterThan(0)
    expect((stored[exif - 2] ?? 0) * 256 + (stored[exif - 1] ?? 0)).toBe(34)
    expect(stored.length).toBeLessThan(PHOTO_WITH_GPS.length)
    expect(JSON.stringify(record?.request?.body)).not.toMatch(/latitude|longitude|gps/i)
    expect(record?.request?.body).toMatchObject({ p_media: { kind: 'foto', mime: 'image/jpeg', durationS: null, capturedAt: null } })
    // The hash and the size are those of what was stored (after the strip), not of what the phone sent.
    expect(record?.request?.body).toMatchObject({ p_media: { contentSha256: sha256(stored), byteSize: stored.length } })
    expect(sha256(stored)).not.toBe(sha256(PHOTO_WITH_GPS))
  })

  it('a position sent with the photo, in any field, is never read, stored or logged', async () => {
    allWell()
    parts = upload(PHOTO, {
      // Neither does the phone get to say what the hash or the size are.
      contentSha256: 'f'.repeat(64),
      byteSize: '1',
      location: JSON.stringify({ latitude: 9.51234, longitude: -74.49876, accuracyM: 12.5 }),
      latitude: '9.51234',
      longitude: '-74.49876',
      accuracyM: '12.5',
    })

    await expect(media(eventAs(UserRole.OM_TECHNICIAN, VISIT))).resolves.toBeNull()

    const record = calls()[1]?.request?.body as { p_media: object }
    expect(Object.keys(record.p_media).sort()).toEqual([
      'byteSize', 'capturedAt', 'clientCapturedAt', 'contentSha256', 'durationS', 'id', 'kind', 'mime', 'storagePath', 'visitId',
    ])
    expect(JSON.stringify(calls().map((call) => call.path))).not.toMatch(POSITION_TRACE)
    expect(JSON.stringify(record)).not.toMatch(POSITION_TRACE)
    expect(JSON.stringify(record)).not.toContain('f'.repeat(64))
    expect(logger.error).not.toHaveBeenCalled()
    for (const spy of Object.values(logs)) expect(spy).not.toHaveBeenCalled()
  })

  it('a photo that cannot be read as a JPEG is not stored, and says so for that file only', async () => {
    parts = upload(file(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x30, 1, 2, 3]), 'image/jpeg'))

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    expect(await statusOf(media(event))).toBe(400)
    expect(await messageOf(media(event))).toBe('Ese archivo no es válido.')
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
    // The refusal is logged: which file and how big, never what is in it.
    expect(logger.error).toHaveBeenCalledTimes(2)
    const logged = String((vi.mocked(logger.error).mock.calls[0]?.[1] as Error).message)
    expect(logged).toBe(`Unreadable photo (media ${MEDIA_ID}, 9 bytes, stage strip)`)
    expect(vi.mocked(logger.error).mock.calls[0]?.[0]).toBe('visits')
  })

  it('media refuses a type a report would refuse', async () => {
    const refused: Array<[string, Part]> = [
      ['a pdf as a photo', { ...file(new Uint8Array([1]), 'application/pdf'), name: 'file' }],
      ['a gif', file(new Uint8Array([1]), 'image/gif')],
      ['a video', file(new Uint8Array([1]), 'video/mp4')],
      ['no type', file(new Uint8Array([1]), '')],
    ]
    for (const [name, part] of refused) {
      parts = [field('id', MEDIA_ID), field('kind', 'foto'), part]
      expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT))), name).toBe(400)
    }
    // The audio of a kind the app does not record, and a photo that is not a JPEG: the phone makes neither.
    parts = [field('id', MEDIA_ID), field('kind', 'audio'), file(new Uint8Array([1]), 'audio/wav')]
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    parts = [field('id', MEDIA_ID), field('kind', 'foto'), file(new Uint8Array([1]), 'image/png')]
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    // A voice note sent as a photo, and a photo as a voice note.
    parts = [field('id', MEDIA_ID), field('kind', 'foto'), VOICE]
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    parts = [field('id', MEDIA_ID), field('kind', 'audio'), PHOTO]
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('a HEIC, a PNG or a photo recorded as a voice note is refused at upload, and logged by id and size only', async () => {
    const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0))
    const heic = new Uint8Array([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii('heic'), 0, 0, 0, 0, ...ascii('GPS-SECRET')])
    const png = new Uint8Array([0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
    const cases: Array<[string, Uint8Array, string]> = [
      ['a HEIC as m4a', heic, 'audio/mp4'],
      ['a PNG as webm', png, 'audio/webm'],
      ['a JPEG as m4a', new Uint8Array(PHOTO_WITH_GPS), 'audio/mp4'],
      ['an m4a with nothing in it', new Uint8Array([0, 0, 0, 0x18, ...ascii('ftyp')]), 'audio/mp4'],
    ]
    for (const [name, bytes, type] of cases) {
      vi.mocked(logger.error).mockClear()
      parts = [field('id', MEDIA_ID), field('kind', 'audio'), file(bytes, type)]

      const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
      expect(await statusOf(media(event)), name).toBe(400)
      expect(await messageOf(media(event)), name).toBe('Ese archivo no es válido.')
      expect(logger.error, name).toHaveBeenCalledWith('visits', expect.objectContaining({ message: `Not audio (media ${MEDIA_ID}, ${bytes.length} bytes, stage signature)` }))
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('an m4a that is audio is stored; ogg and mp3 are not a visit\'s', async () => {
    allWell()
    const m4a = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0, 0])
    parts = [field('id', MEDIA_ID), field('kind', 'audio'), file(m4a, 'audio/mp4')]
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(calls()[0]?.path).toBe(`/object/visit-media/${VISIT}/${MEDIA_ID}.m4a`)

    supabase.supabaseRequest.mockClear()
    for (const type of ['audio/ogg', 'audio/mpeg']) {
      parts = [field('id', MEDIA_ID), field('kind', 'audio'), file(m4a, type)]
      expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT))), type).toBe(400)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('refuses what is empty, too large, or has no id or a kind of its own, before the database', async () => {
    const big = file(new Uint8Array(4 * 1024 * 1024 + 1), 'audio/webm')
    for (const bad of [
      [field('id', MEDIA_ID), field('kind', 'audio')],
      [field('id', MEDIA_ID), field('kind', 'audio'), file(new Uint8Array(), 'audio/webm')],
      [field('id', MEDIA_ID), field('kind', 'audio'), big],
      [field('id', 'x'), field('kind', 'audio'), VOICE],
      [field('id', MEDIA_ID), field('kind', 'video'), VOICE],
    ]) {
      parts = bad
      expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    }
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, 'no-es-un-id')))).toBe(400)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('what the phone only claims never refuses the file: a duration or a time that cannot be read is left out', async () => {
    allWell()
    parts = upload(VOICE, { durationS: '9000', capturedAt: 'ayer', clientNow: 'mañana' })

    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(calls()[1]?.request?.body).toMatchObject({ p_media: { durationS: null, capturedAt: null, clientCapturedAt: null } })
  })

  /** Storage as it answers when the file is already in place (409) and is asked to read it back. */
  function storageHolds(stored: Uint8Array<ArrayBuffer>) {
    supabase.supabaseRequest.mockImplementation(async (_event, api, path, request) => {
      if (api === SupabaseApi.STORAGE && String(path).startsWith('/object/authenticated/')) return new Blob([stored])
      if (api === SupabaseApi.STORAGE) {
        const err = Object.assign(new FetchError('exists'), { response: { status: 409 } })
        if (request?.tolerate?.(err)) return null
        throw err
      }
      return null
    })
  }

  it('the same file sent again is one more call that answers the same: Storage finding it in place is success', async () => {
    storageHolds(VOICE_BYTES)
    parts = upload(VOICE)

    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(calls().filter((call) => call.path === '/rpc/record_visit_media')).toHaveLength(2)
  })

  it('a file already in place is recorded as it is in Storage, never as what this retry carried', async () => {
    const inStorage = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9])
    storageHolds(inStorage)
    parts = upload(VOICE)

    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)

    const record = calls().find((call) => call.path === '/rpc/record_visit_media')
    expect(record?.request?.body).toMatchObject({ p_media: { contentSha256: sha256(inStorage), byteSize: 6 } })
    expect(calls().map((call) => call.path)).toEqual([
      `/object/visit-media/${VISIT}/${MEDIA_ID}.webm`,
      `/object/authenticated/visit-media/${VISIT}/${MEDIA_ID}.webm`,
      '/rpc/record_visit_media',
    ])
  })

  it('a photo pre-planted at the path with its metadata is refused and never recorded', async () => {
    // Anyone may write the visit's folder directly: what is there is not what this server would store.
    storageHolds(new Uint8Array(PHOTO_WITH_GPS))
    parts = upload(PHOTO)

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    expect(await statusOf(media(event))).toBe(400)
    expect(await messageOf(media(event))).toBe('Ese archivo no es válido.')
    expect(calls().every((call) => call.path !== '/rpc/record_visit_media')).toBe(true)
    // Which file and how big, never what is in it.
    const [scope, logged] = vi.mocked(logger.error).mock.calls[0] ?? []
    expect(scope).toBe('visits')
    expect(String((logged as Error).message)).toBe(
      `Stored photo differs from what the server stores and is not clean (media ${MEDIA_ID}, stored ${PHOTO_WITH_GPS.length} bytes, sent ${strippedLength()} bytes)`,
    )
  })

  it('a photo already in place that is clean is recorded as it is, even when it differs from this retry', async () => {
    const clean = stripPhotoMetadata(PHOTO_WITH_GPS)
    expect(clean).not.toBeNull()
    // A clean photo that is not the one this request carries: stripping it changes nothing.
    storageHolds(clean as Uint8Array<ArrayBuffer>)
    parts = upload(file(new Uint8Array(PHOTO_WITH_GPS), 'image/jpeg'))
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(calls().find((call) => call.path === '/rpc/record_visit_media')?.request?.body).toMatchObject({
      p_media: { contentSha256: sha256(clean as Uint8Array), byteSize: (clean as Uint8Array).length },
    })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a voice note already in place that differs, and is audio, is recorded as stored, and the mismatch is logged', async () => {
    const otherAudio = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9])
    storageHolds(otherAudio)
    parts = upload(VOICE)

    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(calls().find((call) => call.path === '/rpc/record_visit_media')?.request?.body).toMatchObject({
      p_media: { contentSha256: sha256(otherAudio), byteSize: 6 },
    })
    const [scope, logged] = vi.mocked(logger.error).mock.calls[0] ?? []
    expect(scope).toBe('visits')
    expect(String((logged as Error).message)).toBe(`Stored audio differs from what was sent (media ${MEDIA_ID}, stored 6 bytes, sent 8 bytes)`)
  })

  it('a voice note already in place that is not audio is refused and never recorded', async () => {
    // A photo (its GPS with it) planted at the path of a voice note: the bytes are not what the endpoint checked.
    storageHolds(new Uint8Array([9, 9, 9, 9, 9, 9]))
    parts = upload(VOICE)

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    expect(await statusOf(media(event))).toBe(400)
    expect(await messageOf(media(event))).toBe('Ese archivo no es válido.')
    expect(calls().every((call) => call.path !== '/rpc/record_visit_media')).toBe(true)
    const [scope, logged] = vi.mocked(logger.error).mock.calls[0] ?? []
    expect(scope).toBe('visits')
    expect(String((logged as Error).message)).toBe(`Stored audio is not audio (media ${MEDIA_ID}, stored 6 bytes, sent 8 bytes)`)
  })

  it('a failure after the file went in leaves a retry that finds the file and writes the row', async () => {
    let attempt = 0
    supabase.supabaseRequest.mockImplementation(async (_event, _api, path, request) => {
      if (path === '/rpc/record_visit_media' && attempt++ === 0) {
        throw Object.assign(new FetchError('down'), { response: { status: 503 } })
      }
      if (String(path).startsWith('/object/authenticated/')) return new Blob([VOICE_BYTES])
      if (String(path).startsWith('/object/') && attempt > 0) {
        const err = Object.assign(new FetchError('exists'), { data: { statusCode: '409' } })
        if (request?.tolerate?.(err)) return null
        throw err
      }
      return null
    })
    parts = upload(VOICE)

    await expect(media(eventAs(UserRole.OM_TECHNICIAN, VISIT))).rejects.toBeInstanceOf(FetchError)
    expect(await statusOf(media(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(calls().map((call) => call.path)).toEqual([
      `/object/visit-media/${VISIT}/${MEDIA_ID}.webm`,
      '/rpc/record_visit_media',
      `/object/visit-media/${VISIT}/${MEDIA_ID}.webm`,
      `/object/authenticated/visit-media/${VISIT}/${MEDIA_ID}.webm`,
      '/rpc/record_visit_media',
    ])
  })

  it('a visit that is not his, or is past its days, is a refusal in words that name no place', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('denied'), { response: { status: 400 }, data: { statusCode: '403', message: 'new row violates row-level security policy' } })
      if (request?.tolerate?.(err)) return null
      throw err
    })
    parts = upload(VOICE)

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    expect(await statusOf(media(event))).toBe(403)
    const message = await messageOf(media(event))
    expect(message).toBe('No se pudo guardar. Solo quien abrió la visita puede agregarle archivos, y hasta 15 días después.')
    expect(message).not.toMatch(/ubicaci|gps|lejos|granja|monitor/i)
    // Nothing is recorded for a file that is not in storage.
    expect(calls().every((call) => call.path !== '/rpc/record_visit_media')).toBe(true)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('only the row-level-security refusal is final: a 403 about the token or the gateway is retryable, and logged', async () => {
    const faults: Array<Record<string, unknown>> = [
      { response: { status: 403 }, data: { statusCode: '403', error: 'Unauthorized', message: 'exp claim timestamp check failed' } },
      { response: { status: 400 }, data: { statusCode: '403', error: 'Unauthorized', message: 'Invalid Compact JWS' } },
      { response: { status: 403 } },
    ]
    for (const fault of faults) {
      supabase.supabaseRequest.mockReset()
      vi.mocked(logger.error).mockClear()
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('forbidden'), fault)
        if (request?.tolerate?.(err)) return null
        throw err
      })
      parts = upload(VOICE)

      const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
      expect(await statusOf(media(event))).toBe(500)
      expect(await messageOf(media(event))).toBe('No pudimos guardar en este momento. Se reintentará.')
      expect(calls().every((call) => call.path !== '/rpc/record_visit_media')).toBe(true)
      expect(logger.error).toHaveBeenCalledWith('visits', expect.any(FetchError))
    }
  })

  it('is for technicians: nobody else passes the guard', async () => {
    parts = upload(VOICE)
    for (const role of [UserRole.RESIDENT, UserRole.ADMIN, UserRole.QUALITY, UserRole.COORDINATOR]) {
      expect(await statusOf(media(eventAs(role, VISIT)))).toBe(403)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })
})

describe('PUT /api/visits/[id]/text', () => {
  it('saves the text as a new one, trimmed, with the time corrected', async () => {
    allWell()
    body = { id: TEXT_ID, text: '  Cambié el fusible.\n', writtenAt: '2026-12-02T14:40:00Z', clientNow: '2026-12-02T14:50:00Z' }

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(text(event)).resolves.toBeNull()

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(sent()).toEqual({
      path: '/rpc/save_visit_text',
      body: {
        p_visit_id: VISIT,
        p_text_id: TEXT_ID,
        p_body: 'Cambié el fusible.',
        p_written_at: '2026-12-02T14:50:00.000Z',
        p_client_written_at: '2026-12-02T14:40:00Z',
      },
    })
    expect(setResponseStatus).toHaveBeenCalledWith(expect.anything(), 204)
  })

  it('text over 4,000 characters is refused, and 4,000 are not; an empty one clears', async () => {
    allWell()
    body = { id: TEXT_ID, text: 'a'.repeat(4001) }
    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    expect(await statusOf(text(event))).toBe(400)
    expect(await messageOf(text(event))).toBe('El texto es demasiado largo.')
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()

    body = { id: TEXT_ID, text: 'a'.repeat(4000) }
    expect(await statusOf(text(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    supabase.supabaseRequest.mockClear()
    body = { id: TEXT_ID, text: '' }
    expect(await statusOf(text(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(sent().body).toMatchObject({ p_body: '', p_written_at: null, p_client_written_at: null })
  })

  it('refuses a malformed id or a text that is not a text before the database, and never logs what was typed', async () => {
    for (const bad of [{ id: 'x', text: 'hola' }, { id: TEXT_ID }, { id: TEXT_ID, text: 7 }, { id: TEXT_ID, text: { lat: 9.5 } }]) {
      body = bad
      expect(await statusOf(text(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(400)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a time the phone sends that cannot be read is the database\'s now', async () => {
    allWell()
    body = { id: TEXT_ID, text: 'hola', writtenAt: 'ayer', clientNow: 'x' }
    expect(await statusOf(text(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
    expect(sent().body).toMatchObject({ p_written_at: null, p_client_written_at: null })
  })

  it('a visit that is not his or is past its days is refused in words that name no place', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), { response: { status: 403 }, data: { message: 'No puedes agregar texto a esa visita.' } })
      if (request?.tolerate?.(err)) return null
      throw err
    })
    body = { id: TEXT_ID, text: 'secreto 4321' }

    expect(await statusOf(text(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(403)
    expect(await messageOf(text(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toMatch(/hasta 15 días después/)
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toMatch(/secreto|4321/)
  })

  it('is for technicians: nobody else passes the guard', async () => {
    body = { id: TEXT_ID, text: 'hola' }
    for (const role of [UserRole.RESIDENT, UserRole.ADMIN, UserRole.QUALITY]) {
      expect(await statusOf(text(eventAs(role, VISIT)))).toBe(403)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })
})

describe('POST /api/visits/[id]/review', () => {
  it('answers what the review answers, for the visit of the route', async () => {
    const outcome = { status: 'revisado', covered: ['motivo'], missing: ['trabajo', 'novedades', 'equipos', 'personas'], inaudible: false }
    visitReview.reviewVisit.mockResolvedValue(outcome as Awaited<ReturnType<typeof VisitReview.reviewVisit>>)

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(review(event)).resolves.toEqual(outcome)

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(visitReview.reviewVisit).toHaveBeenCalledWith(event, VISIT)
  })

  it('an unavailable review is an answer, not an error: nobody is asked to redo anything', async () => {
    visitReview.reviewVisit.mockResolvedValue({ status: 'no_disponible', covered: [], missing: [], inaudible: false } as Awaited<ReturnType<typeof VisitReview.reviewVisit>>)

    expect(await statusOf(review(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
  })

  it('a malformed id is refused, and so is anybody who is not a technician', async () => {
    expect(await statusOf(review(eventAs(UserRole.OM_TECHNICIAN, 'x')))).toBe(400)
    for (const role of [UserRole.RESIDENT, UserRole.QUALITY, UserRole.ADMIN]) {
      expect(await statusOf(Promise.resolve().then(() => review(eventAs(role, VISIT))))).toBe(403)
    }
    expect(visitReview.reviewVisit).not.toHaveBeenCalled()
  })
})

describe('POST /api/visits/[id]/publish', () => {
  it('answers what the publication answers, for the visit of the route', async () => {
    publishVisit.publishVisit.mockResolvedValue(VisitPublishOutcome.ALREADY_PUBLISHED)

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(publish(event)).resolves.toEqual({ outcome: VisitPublishOutcome.ALREADY_PUBLISHED })

    expect(event.context.requirePermission).toHaveBeenCalledWith('visits:create')
    expect(publishVisit.publishVisit).toHaveBeenCalledWith(event, VISIT)
  })

  it('the technician\'s request answers at once: the alerts are handed to the platform, after the visit is posted', async () => {
    publishVisit.publishVisit.mockResolvedValue(VisitPublishOutcome.PUBLISHED)
    visitAlerts.checkVisitAlerts.mockReturnValue(new Promise<void>(() => undefined))

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(publish(event)).resolves.toEqual({ outcome: VisitPublishOutcome.PUBLISHED })

    expect(visitAlerts.checkVisitAlerts).toHaveBeenCalledWith(event, VISIT)
    expect(event.waitUntil).toHaveBeenCalledTimes(1)
    expect(publishVisit.publishVisit.mock.invocationCallOrder[0]).toBeLessThan(
      visitAlerts.checkVisitAlerts.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('evaluation errors never fail the publish', async () => {
    publishVisit.publishVisit.mockResolvedValue(VisitPublishOutcome.PUBLISHED)
    visitAlerts.checkVisitAlerts.mockRejectedValue(new Error('base caída'))

    const event = eventAs(UserRole.OM_TECHNICIAN, VISIT)
    await expect(publish(event)).resolves.toEqual({ outcome: VisitPublishOutcome.PUBLISHED })
    await expect(event.waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined()
  })

  it('a publish that fails evaluates nothing now: the daily sweep will', async () => {
    publishVisit.publishVisit.mockRejectedValue(createError({ statusCode: 500, statusMessage: 'Discord' }))

    expect(await statusOf(publish(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(500)
    expect(visitAlerts.checkVisitAlerts).not.toHaveBeenCalled()
  })

  it('nowhere to post is an answer, not an error: the phone has nothing left to do', async () => {
    publishVisit.publishVisit.mockResolvedValue(VisitPublishOutcome.NO_CHANNEL)

    expect(await statusOf(publish(eventAs(UserRole.OM_TECHNICIAN, VISIT)))).toBe(200)
  })

  it('a malformed id is refused, and so is anybody who is not a technician', async () => {
    expect(await statusOf(publish(eventAs(UserRole.OM_TECHNICIAN, 'x')))).toBe(400)
    for (const role of [UserRole.RESIDENT, UserRole.QUALITY, UserRole.ADMIN, UserRole.COORDINATOR]) {
      expect(await statusOf(Promise.resolve().then(() => publish(eventAs(role, VISIT))))).toBe(403)
    }
    expect(publishVisit.publishVisit).not.toHaveBeenCalled()
  })
})
