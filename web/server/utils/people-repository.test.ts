import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ClaimableRole,
  PersonStatus,
  RegisterOutcome,
  SecurityEvent,
} from '~/features/people/types'
import {
  listPeople,
  loadAccessSwitch,
  movePerson,
  registerPerson,
  reinstatePerson,
  resetAccess,
  retirePerson,
  setAccessEnabled,
} from './people-repository'

// The calls to the database's functions of people: what is sent (the caller's own token, the names of the arguments),
// what is read back, and how a refusal reaches the person — in the words the database wrote.

vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const fetcher = vi.fn()
const event = { context: { accessToken: 'user-token' } } as unknown as H3Event

function failure(status: number, data: unknown): FetchError {
  const error = new FetchError(`[POST] "https://supabase.test/rest/v1/rpc/x": ${status} Error`)
  error.response = { status } as Response
  error.data = data
  return error
}

async function refusalOf(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, data: err.data as unknown }
  }
  throw new Error('it did not refuse')
}

const PERSON_ID = '00000000-0000-4000-8000-00000000000a'
const PROJECT_ID = '10000000-0000-4000-8000-000000000001'

beforeEach(() => {
  fetcher.mockReset()
  vi.stubGlobal('$fetch', fetcher)
})

describe('registerPerson', () => {
  const INPUT = {
    projectId: PROJECT_ID,
    cedulaDigest: 'a'.repeat(64),
    cedulaLast4: '7890',
    name: 'Ana Pérez',
    company: 'Solé',
    role: ClaimableRole.STOREKEEPER,
  }

  it('sends the digest and the person with the caller\'s own token, and nothing of the cédula', async () => {
    fetcher.mockResolvedValue([
      {
        outcome: 'registrada',
        person_id: PERSON_ID,
        activation_key: 'K7M2QX9A',
        existing_project_code: null,
        existing_project_name: null,
        existing_status: null,
      },
    ])

    const registered = await registerPerson(event, INPUT)

    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/register_person',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
        body: {
          p_project_id: PROJECT_ID,
          p_cedula_hmac: 'a'.repeat(64),
          p_last4: '7890',
          p_name: 'Ana Pérez',
          p_company: 'Solé',
          p_role: 'almacenista',
        },
      }),
    )
    expect(registered).toEqual({
      outcome: RegisterOutcome.REGISTERED,
      personId: PERSON_ID,
      activationKey: 'K7M2QX9A',
      existing: null,
    })
  })

  it('says where a cédula already is, with no key, for whoever the database lets know', async () => {
    fetcher.mockResolvedValue([
      {
        outcome: 'ya_registrada',
        person_id: PERSON_ID,
        activation_key: null,
        existing_project_code: '0054',
        existing_project_name: 'Magangué',
        existing_status: 'registrada',
      },
    ])

    expect(await registerPerson(event, INPUT)).toEqual({
      outcome: RegisterOutcome.ALREADY_REGISTERED,
      personId: PERSON_ID,
      activationKey: null,
      existing: { projectCode: '0054', projectName: 'Magangué', status: PersonStatus.REGISTERED },
    })
  })

  it('says only that she exists when the database hides where', async () => {
    fetcher.mockResolvedValue([
      {
        outcome: 'ya_registrada',
        person_id: null,
        activation_key: null,
        existing_project_code: null,
        existing_project_name: null,
        existing_status: null,
      },
    ])

    expect(await registerPerson(event, INPUT)).toEqual({
      outcome: RegisterOutcome.ALREADY_REGISTERED,
      personId: null,
      activationKey: null,
      existing: null,
    })
  })

  it.each([
    ['42501', 403, 'FORBIDDEN'],
    ['22023', 400, 'BAD_REQUEST'],
    ['54000', 429, 'CONFLICT'],
  ])('puts a refusal %s in the words the database wrote, with status %i', async (code, status, kind) => {
    fetcher.mockRejectedValue(failure(400, { code, message: 'Lo dice la base.' }))

    expect(await refusalOf(() => registerPerson(event, INPUT))).toEqual({
      status,
      data: { status: kind, message: 'Lo dice la base.' },
    })
  })

  it('refuses an answer that is not what the database promises', async () => {
    fetcher.mockResolvedValue([{ outcome: 'aprobada' }])

    await expect(registerPerson(event, INPUT)).rejects.toThrow()
  })

  it('does not put anything else in the person\'s mouth: an outage is the transport\'s generic answer', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'relation "people" does not exist' }))

    const { data } = await refusalOf(() => registerPerson(event, INPUT))

    expect(JSON.stringify(data)).not.toContain('people')
  })
})

describe('resetAccess', () => {
  it('asks for a new key for the person and gives it back', async () => {
    fetcher.mockResolvedValue('Z3N8MP4Q')

    expect(await resetAccess(event, PERSON_ID)).toBe('Z3N8MP4Q')
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/reset_access')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: { p_person_id: PERSON_ID } })
  })

  it('refuses an answer that is not a key', async () => {
    fetcher.mockResolvedValue({ key: 'x' })

    await expect(resetAccess(event, PERSON_ID)).rejects.toThrow()
  })
})

const PERSON_ROW = {
  id: PERSON_ID,
  full_name: 'Nora Almacén',
  cedula_last4: '0001',
  company: 'Solé',
  role: 'almacenista',
  status: 'activo',
  project_id: PROJECT_ID,
  project_code: '0054',
  project_name: 'Magangué',
  since: '2026-12-03T10:00:00.000Z',
  can_retire: true,
  last_security_event: null,
  last_security_event_at: null,
}

describe('listPeople', () => {
  it('asks for a page and one row more, and gives the card of each person with no digest', async () => {
    fetcher.mockResolvedValue([
      {
        ...PERSON_ROW,
        last_security_event: 'entro_en_otro_telefono',
        last_security_event_at: '2026-12-04T09:00:00.000Z',
        cedula_hmac: 'leaked',
      },
    ])

    const page = await listPeople(event, 2)

    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: { p_limit: 51, p_offset: 50 } })
    expect(page).toEqual({
      hasMore: false,
      items: [
        {
          id: PERSON_ID,
          name: 'Nora Almacén',
          cedulaLast4: '0001',
          company: 'Solé',
          role: ClaimableRole.STOREKEEPER,
          status: PersonStatus.ACTIVE,
          project: { id: PROJECT_ID, code: '0054', name: 'Magangué' },
          since: '2026-12-03T10:00:00.000Z',
          canRetire: true,
          lastSecurityEvent: SecurityEvent.ENTERED_OTHER_PHONE,
          lastSecurityEventAt: '2026-12-04T09:00:00.000Z',
        },
      ],
    })
    expect(JSON.stringify(page)).not.toContain('leaked')
  })

  it('reads a person who has not activated and a lock, and says there is more when the extra row comes', async () => {
    fetcher.mockResolvedValue([
      { ...PERSON_ROW, status: 'registrada', last_security_event: 'bloqueada', last_security_event_at: '2026-12-04T09:00:00.000Z' },
      ...Array.from({ length: 50 }, () => PERSON_ROW),
    ])

    const page = await listPeople(event, 1)

    expect(page.items[0]).toMatchObject({
      status: PersonStatus.REGISTERED,
      lastSecurityEvent: SecurityEvent.LOCKED,
    })
    expect(page.hasMore).toBe(true)
    expect(page.items).toHaveLength(50)
  })

  it('refuses a card that is not what the database promises', async () => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, role: 'admin' }])
    await expect(listPeople(event, 1)).rejects.toThrow()
    fetcher.mockResolvedValue([{ ...PERSON_ROW, last_security_event: 'algo' }])
    await expect(listPeople(event, 1)).rejects.toThrow()
  })
})

describe('retiring, reinstating and moving', () => {
  it('send the names of their arguments', async () => {
    fetcher.mockResolvedValue(null)

    await retirePerson(event, PERSON_ID)
    await reinstatePerson(event, PERSON_ID)
    await movePerson(event, PERSON_ID, PROJECT_ID)

    expect(fetcher.mock.calls.map(([path, options]) => [path, (options as { body: unknown }).body])).toEqual([
      ['/rest/v1/rpc/retire_person', { p_person_id: PERSON_ID }],
      ['/rest/v1/rpc/reinstate_person', { p_person_id: PERSON_ID }],
      ['/rest/v1/rpc/move_person', { p_person_id: PERSON_ID, p_project_id: PROJECT_ID }],
    ])
  })

  it('put a refusal in the words the database wrote', async () => {
    fetcher.mockRejectedValue(failure(403, { code: '42501', message: 'No puedes retirar a esa persona.' }))

    expect(await refusalOf(() => retirePerson(event, PERSON_ID))).toEqual({
      status: 403,
      data: { status: 'FORBIDDEN', message: 'No puedes retirar a esa persona.' },
    })
  })
})

describe('the kill switch', () => {
  it('reads whether it is open and who changed it last', async () => {
    fetcher.mockImplementation(async (path: string) => {
      if (path === '/rest/v1/access_settings') return [{ cedula_access_enabled: true }]
      return [{ changed_by_name: 'Darío Admin', changed_at: '2026-12-04T09:00:00.000Z' }]
    })

    expect(await loadAccessSwitch(event)).toEqual({
      enabled: true,
      updatedBy: 'Darío Admin',
      updatedAt: '2026-12-04T09:00:00.000Z',
    })
  })

  it('says nobody changed it when the log is empty', async () => {
    fetcher.mockImplementation(async (path: string) =>
      path === '/rest/v1/access_settings' ? [{ cedula_access_enabled: false }] : [],
    )

    expect(await loadAccessSwitch(event)).toEqual({ enabled: false, updatedBy: null, updatedAt: null })
  })

  it('reads an empty answer, which is what a caller without the right gets, as a failure', async () => {
    fetcher.mockResolvedValue([])

    await expect(loadAccessSwitch(event)).rejects.toThrow()
  })

  it('opens and closes it by the name of its argument', async () => {
    fetcher.mockResolvedValue(null)

    await setAccessEnabled(event, true)

    expect(fetcher.mock.calls[0]).toEqual([
      '/rest/v1/rpc/set_cedula_access',
      expect.objectContaining({ body: { p_enabled: true } }),
    ])
  })
})
