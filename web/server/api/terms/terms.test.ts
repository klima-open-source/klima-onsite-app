import type { H3Event } from 'h3'
import type { Permission } from '~/config/permissions'
import type { User } from '~/types/user'
import type * as Supabase from '~~/server/utils/supabase'
import { createHash } from 'node:crypto'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { hasPermission } from '~/core/permissions'
import { ClientPlatform } from '~/features/terms/types'
import { UserRole } from '~/types/user'
import list from './index.get'
import record from './index.post'

// What the terms endpoints offer and refuse. The database is a stand-in (its
// side is `supabase/tests/access.sql`): which call each request ends in, with
// what, and what the server answers on its own, are the real ones.

const supabase = vi.hoisted(() => ({
  supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>(),
}))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  ...supabase,
}))

// The real text still has the values legal has to fill: these tests choose it.
const text = vi.hoisted(() => ({ current: 'Texto de prueba, ya sin llaves.' }))
vi.mock('~/features/terms/text', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/features/terms/text')>()
  return {
    ...actual,
    get TERMS_TEXT() {
      return text.current
    },
    TERMS_VERSION: '2026-12-01',
  }
})

let body: unknown = null
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('setResponseStatus', vi.fn())

function person(role: UserRole): User {
  return {
    id: `${role}-id`,
    email: `${role}@x.test`,
    name: null,
    role,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function eventAs(role: UserRole) {
  const requirePermission = vi.fn((permission: Permission) => {
    if (!hasPermission(ROLE_PERMISSIONS, role, permission)) {
      throw createError({ statusCode: 403, statusMessage: 'denied' })
    }
  })
  return {
    context: { requirePermission, user: person(role), accessToken: 'token', params: {} },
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

const DECISION = {
  version: '2026-12-01',
  accepted: true,
  platform: ClientPlatform.ANDROID,
  appVersion: '1.0.0',
  clientDecidedAt: '2026-12-02T10:00:00-05:00',
}

/** What `my_terms_status()` answers: the published version and the caller's last decision. */
const status = (row: Record<string, unknown>) => [
  { current_version: null, decided_version: null, accepted: null, decided_at: null, ...row },
]

beforeEach(() => {
  supabase.supabaseRequest.mockReset()
  text.current = 'Texto de prueba, ya sin llaves.'
  body = null
})

describe('GET /api/terms', () => {
  it('offers the text with who must decide, and no decision yet', async () => {
    supabase.supabaseRequest.mockResolvedValue(status({ current_version: '2026-12-01' }))

    const event = eventAs(UserRole.OM_TECHNICIAN)
    await expect(list(event)).resolves.toEqual({
      version: '2026-12-01',
      required: true,
      text: text.current,
      decision: null,
    })
    expect(event.context.requirePermission).toHaveBeenCalledWith('terms:accept')
  })

  it('says what the caller decided, and that a resident is not required to', async () => {
    supabase.supabaseRequest.mockResolvedValue(
      status({
        current_version: '2026-12-01',
        decided_version: '2026-12-01',
        accepted: false,
        decided_at: '2026-12-02T15:00:00+00:00',
      }),
    )

    await expect(list(eventAs(UserRole.RESIDENT))).resolves.toEqual({
      version: '2026-12-01',
      required: false,
      text: text.current,
      decision: { version: '2026-12-01', accepted: false, decidedAt: '2026-12-02T15:00:00+00:00' },
    })
  })

  it('terms are not offered while the text has placeholders or is not published', async () => {
    const message = 'Los términos aún no están publicados.'

    // Published in the database, but the text still has what legal must fill.
    supabase.supabaseRequest.mockResolvedValue(status({ current_version: '2026-12-01' }))
    text.current = 'SOLENIUM S.A.S. (NIT {NIT}), escribe a {CORREO_DATOS}.'
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(await messageOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(message)

    // A filled text that no migration published.
    text.current = 'Texto de prueba, ya sin llaves.'
    supabase.supabaseRequest.mockResolvedValue(status({}))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(await messageOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(message)

    // A newer text published than the one this server knows.
    supabase.supabaseRequest.mockResolvedValue(status({ current_version: '2027-01-01' }))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
  })

  it('every role of the app may read it, and a role nobody defined may not', async () => {
    supabase.supabaseRequest.mockResolvedValue(status({ current_version: '2026-12-01' }))

    for (const role of Object.values(UserRole)) {
      expect(await statusOf(list(eventAs(role)))).toBe(200)
    }
    expect(await statusOf(list(eventAs('jefe_de_algo' as UserRole)))).toBe(403)
  })
})

describe('POST /api/terms', () => {
  it('records the decision of the caller, with a text hash the server computed', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = DECISION

    const event = eventAs(UserRole.OM_TECHNICIAN)
    await expect(record(event)).resolves.toBeNull()

    expect(event.context.requirePermission).toHaveBeenCalledWith('terms:accept')
    expect(supabase.supabaseRequest).toHaveBeenCalledExactlyOnceWith(
      event,
      expect.anything(),
      '/rpc/record_terms_decision',
      {
        method: 'POST',
        body: {
          p_version: '2026-12-01',
          p_text_sha256: createHash('sha256').update(text.current, 'utf8').digest('hex'),
          p_accepted: true,
          p_platform: 'android',
          p_app_version: '1.0.0',
          p_client_decided_at: '2026-12-02T10:00:00-05:00',
        },
      },
    )
  })

  it("the server, not the phone, computes the text's hash", async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    // A phone that sends its own hash, or its own text, is not believed.
    body = { ...DECISION, textSha256: '0'.repeat(64), text: 'otro texto', userId: 'otra-persona' }

    await record(eventAs(UserRole.OM_TECHNICIAN))

    const sent = supabase.supabaseRequest.mock.calls[0]?.[3]?.body as Record<string, unknown>
    expect(sent.p_text_sha256).toBe(createHash('sha256').update(text.current, 'utf8').digest('hex'))
    expect(Object.keys(sent).toSorted()).toEqual(
      [
        'p_accepted',
        'p_app_version',
        'p_client_decided_at',
        'p_platform',
        'p_text_sha256',
        'p_version',
      ].toSorted(),
    )
  })

  it('records a refusal as well', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = { ...DECISION, accepted: false }

    await record(eventAs(UserRole.OM_TECHNICIAN))

    expect(supabase.supabaseRequest.mock.calls[0]?.[3]?.body).toMatchObject({ p_accepted: false })
  })

  it('a decision on another version is refused', async () => {
    body = { ...DECISION, version: '2026-11-01' }

    const event = eventAs(UserRole.OM_TECHNICIAN)
    expect(await statusOf(record(event))).toBe(400)
    expect(await messageOf(record(event))).toBe('Esa versión de los términos ya no está vigente.')
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('refuses a malformed decision before the database hears of it', async () => {
    for (const bad of [null, 'acepto', { ...DECISION, platform: 'windows' }, { ...DECISION, accepted: 'sí' }]) {
      body = bad
      expect(await statusOf(record(eventAs(UserRole.OM_TECHNICIAN)))).toBe(400)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('does not take a decision on a text that still has placeholders', async () => {
    text.current = 'NIT {NIT}'
    body = DECISION

    expect(await statusOf(record(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  it('a role nobody defined records nothing', async () => {
    body = DECISION

    expect(await statusOf(record(eventAs('jefe_de_algo' as UserRole)))).toBe(403)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })
})
