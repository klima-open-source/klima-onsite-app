import type { H3Event } from 'h3'
import type { Permission } from '~/config/permissions'
import type { User } from '~/types/user'
import type * as Supabase from '~~/server/utils/supabase'
import { createHash } from 'node:crypto'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { logger } from '~/core/logger'
import { hasPermission } from '~/core/permissions'
import { ClientPlatform } from '~/features/terms/types'
import { UserRole } from '~/types/user'
import { TERMS_NOT_CURRENT, TERMS_NOT_PUBLISHED } from '~~/server/utils/terms-repository'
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

const sha = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')

const DECISION = {
  id: '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d',
  version: '2026-12-01',
  accepted: true,
  platform: ClientPlatform.ANDROID,
  appVersion: '1.0.0',
  clientDecidedAt: '2026-12-02T10:00:00-05:00',
}

/** What `my_terms_status()` answers: the published version and the caller's last decision. */
const status = (row: Record<string, unknown>) => [
  {
    current_version: null,
    current_text_sha256: null,
    decided_version: null,
    accepted: null,
    decided_at: null,
    ...row,
  },
]

/** The published row for the text these tests hold. */
const published = (row: Record<string, unknown> = {}) =>
  status({ current_version: '2026-12-01', current_text_sha256: sha(text.current), ...row })

beforeEach(() => {
  supabase.supabaseRequest.mockReset()
  vi.spyOn(logger, 'error').mockClear().mockImplementation(() => '')
  text.current = 'Texto de prueba, ya sin llaves.'
  body = null
})

describe('GET /api/terms', () => {
  it('offers the text with who must decide, and no decision yet', async () => {
    supabase.supabaseRequest.mockResolvedValue(published())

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
      published({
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
    const message = TERMS_NOT_PUBLISHED

    // Published in the database, but the text still has what legal must fill —
    // found before the database is even asked.
    text.current = 'SOLENIUM S.A.S. (NIT {NIT}), escribe a {CORREO_DATOS}.'
    supabase.supabaseRequest.mockResolvedValue(published())
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(await messageOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(message)
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()

    // A filled text that no migration published.
    text.current = 'Texto de prueba, ya sin llaves.'
    supabase.supabaseRequest.mockResolvedValue(status({}))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(await messageOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(message)

    // A newer text published than the one this server knows.
    supabase.supabaseRequest.mockResolvedValue(
      status({ current_version: '2027-01-01', current_text_sha256: sha(text.current) }),
    )
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
  })

  it('never offers a text the database would refuse: the hash must be the published one', async () => {
    const message = TERMS_NOT_PUBLISHED

    // Same version, other words: the published hash is not this text's.
    supabase.supabaseRequest.mockResolvedValue(published({ current_text_sha256: sha('otro texto') }))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(await messageOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(message)

    // Same version, no hash at all.
    supabase.supabaseRequest.mockResolvedValue(published({ current_text_sha256: null }))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)

    // The hash matches: offered.
    supabase.supabaseRequest.mockResolvedValue(published())
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(200)
  })

  it('a published version with other words is logged; a version nobody published is not', async () => {
    supabase.supabaseRequest.mockResolvedValue(published({ current_text_sha256: sha('otro texto') }))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      'terms',
      new Error('TERMS_TEXT differs from the published hash'),
    )

    vi.mocked(logger.error).mockClear()
    supabase.supabaseRequest.mockResolvedValue(status({}))
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    supabase.supabaseRequest.mockResolvedValue(
      status({ current_version: '2027-01-01', current_text_sha256: sha(text.current) }),
    )
    expect(await statusOf(list(eventAs(UserRole.OM_TECHNICIAN)))).toBe(503)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('every role of the app may read it, and a role nobody defined may not', async () => {
    supabase.supabaseRequest.mockResolvedValue(published())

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
          p_id: DECISION.id,
          p_version: '2026-12-01',
          p_text_sha256: createHash('sha256').update(text.current, 'utf8').digest('hex'),
          p_accepted: true,
          p_platform: 'android',
          p_app_version: '1.0.0',
          p_client_decided_at: '2026-12-02T10:00:00-05:00',
        },
        tolerate: expect.any(Function),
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
        'p_id',
        'p_client_decided_at',
        'p_platform',
        'p_text_sha256',
        'p_version',
      ].toSorted(),
    )
  })

  it('sends the phone’s own id, so sending the same decision again is the database’s retry', async () => {
    supabase.supabaseRequest.mockResolvedValue(null)
    body = DECISION

    await record(eventAs(UserRole.OM_TECHNICIAN))
    await record(eventAs(UserRole.OM_TECHNICIAN))

    const ids = supabase.supabaseRequest.mock.calls.map((call) => (call[3]?.body as { p_id: string }).p_id)
    expect(ids).toEqual([DECISION.id, DECISION.id])
  })

  it('refuses a decision without an id of its own', async () => {
    for (const bad of [{ ...DECISION, id: undefined }, { ...DECISION, id: 'uno' }]) {
      body = bad
      expect(await statusOf(record(eventAs(UserRole.OM_TECHNICIAN)))).toBe(400)
    }
    expect(supabase.supabaseRequest).not.toHaveBeenCalled()
  })

  describe('when the database refuses', () => {
    const refuseWith = (status: number) =>
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('refused'), { response: { status } })
        if (request?.tolerate?.(err)) return null
        throw err
      })

    it('says the version is no longer current, not something about a report, and logs it', async () => {
      refuseWith(400)
      body = DECISION

      const event = eventAs(UserRole.OM_TECHNICIAN)
      expect(await statusOf(record(event))).toBe(400)
      expect(await messageOf(record(event))).toBe(TERMS_NOT_CURRENT)
      expect(logger.error).toHaveBeenCalledWith('terms', expect.any(FetchError))
    })

    it('says the account cannot decide, in words of the terms', async () => {
      refuseWith(403)
      body = DECISION

      expect(await statusOf(record(eventAs(UserRole.OM_TECHNICIAN)))).toBe(403)
      expect(await messageOf(record(eventAs(UserRole.OM_TECHNICIAN)))).toBe(
        'No puedes aceptar los términos con esta cuenta.',
      )
    })

    it('leaves any other failure to the transport', async () => {
      refuseWith(500)
      body = DECISION

      await expect(record(eventAs(UserRole.OM_TECHNICIAN))).rejects.toBeInstanceOf(FetchError)
      expect(logger.error).not.toHaveBeenCalled()
    })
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
    expect(await messageOf(record(event))).toBe(TERMS_NOT_CURRENT)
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
