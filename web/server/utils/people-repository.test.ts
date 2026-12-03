import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AccessEventKind,
  AccessStatus,
  ClaimableRole,
  ImportOutcome,
} from '~/features/people/types'
import {
  listPeople,
  linkPersonAccount,
  loadAccessSwitch,
  movePerson,
  registerPeopleBulk,
  registerPerson,
  reinstatePerson,
  resetAccess,
  retirePerson,
  setAccessEnabled,
  unlinkPersonAccount,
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
    keyMac: 'b'.repeat(64),
    callerIsOffice: false,
  }
  const REGISTERED_ROW = {
    outcome: 'registrada',
    person_id: PERSON_ID,
    existing_project_code: null,
    existing_project_name: null,
    existing_status: null,
    project_code: '0054',
    project_name: 'Magangué',
  }

  it("sends the digest and the person with the caller's own token, and nothing of the cédula", async () => {
    fetcher.mockResolvedValue([REGISTERED_ROW])

    await registerPerson(event, INPUT)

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
          p_key_mac: 'b'.repeat(64),
        },
      }),
    )
  })

  it('gives back the row the list will show her, with what the caller may do, and no key (it is the route\'s)', async () => {
    fetcher.mockResolvedValue([REGISTERED_ROW])

    const answer = await registerPerson(event, INPUT)
    const office = await registerPerson(event, { ...INPUT, callerIsOffice: true })

    expect(answer).toEqual({
      registered: {
        person: {
          id: PERSON_ID,
          name: 'Ana Pérez',
          cedulaLast4: '7890',
          company: 'Solé',
          role: ClaimableRole.STOREKEEPER,
          status: AccessStatus.REGISTERED,
          project: { id: PROJECT_ID, code: '0054', name: 'Magangué' },
          lastEvent: { kind: AccessEventKind.REGISTERED, at: expect.any(String) },
          canReset: true,
          canRetire: true,
          canReinstate: false,
          canMove: false,
          hasLinkedEmail: false,
          linkedEmailMismatch: false,
          deletionRequestedAt: null,
        },
      },
    })
    expect('registered' in office && office.registered.person.canMove).toBe(true)
  })

  it('says where a cédula already is, with no key, for whoever the database lets know', async () => {
    fetcher.mockResolvedValue([
      {
        outcome: 'ya_registrada',
        person_id: PERSON_ID,
        existing_project_code: '0054',
        existing_project_name: 'Magangué',
        existing_status: 'registrada',
        project_code: null,
        project_name: null,
      },
    ])

    expect(await registerPerson(event, INPUT)).toEqual({
      already: { personId: PERSON_ID, projectName: 'Magangué', status: 'registrada' },
    })
  })

  it('says only that she exists when the database hides where', async () => {
    fetcher.mockResolvedValue([
      {
        outcome: 'ya_registrada',
        person_id: null,
        existing_project_code: null,
        existing_project_name: null,
        existing_status: null,
        project_code: null,
        project_name: null,
      },
    ])

    expect(await registerPerson(event, INPUT)).toEqual({
      already: { personId: null, projectName: null, status: null },
    })
  })

  it.each([
    ['42501', 403, 'FORBIDDEN'],
    ['22023', 400, 'BAD_REQUEST'],
    ['54000', 429, 'CONFLICT'],
  ])(
    'puts a refusal %s in the words the database wrote, with status %i',
    async (code, status, kind) => {
      fetcher.mockRejectedValue(failure(400, { code, message: 'Lo dice la base.' }))

      expect(await refusalOf(() => registerPerson(event, INPUT))).toEqual({
        status,
        data: { status: kind, message: 'Lo dice la base.' },
      })
    },
  )

  it('refuses an answer that is not what the database promises', async () => {
    fetcher.mockResolvedValue([{ outcome: 'aprobada' }])

    await expect(registerPerson(event, INPUT)).rejects.toThrow()
  })

  it("does not put anything else in the person's mouth: an outage is the transport's generic answer", async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'relation "people" does not exist' }))

    const { data } = await refusalOf(() => registerPerson(event, INPUT))

    expect(JSON.stringify(data)).not.toContain('people')
  })
})

describe('registerPeopleBulk', () => {
  const ROW = {
    cedulaDigest: 'a'.repeat(64),
    cedulaLast4: '7890',
    name: 'Persona Uno',
    company: 'Solé',
    role: 'almacenista',
    projectId: PROJECT_ID,
  }

  it('sends the rows with their digests, in order, and gives back one outcome per row, in order, with nothing of the row', async () => {
    fetcher.mockResolvedValue([
      { idx: 1, outcome: 'cedula_invalida' },
      { idx: 0, outcome: 'creada' },
      { idx: 2, outcome: 'ya_registrada' },
    ])

    const answer = await registerPeopleBulk(event, [
      ROW,
      { ...ROW, cedulaDigest: null, cedulaLast4: null, projectId: undefined },
      { ...ROW, role: 'admin' },
    ])

    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/register_people_bulk')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
      body: {
        p_rows: [
          {
            cedula_hmac: 'a'.repeat(64),
            last4: '7890',
            name: 'Persona Uno',
            company: 'Solé',
            role: 'almacenista',
            project_id: PROJECT_ID,
          },
          {
            cedula_hmac: null,
            last4: null,
            name: 'Persona Uno',
            company: 'Solé',
            role: 'almacenista',
            project_id: null,
          },
          {
            cedula_hmac: 'a'.repeat(64),
            last4: '7890',
            name: 'Persona Uno',
            company: 'Solé',
            role: 'admin',
            project_id: PROJECT_ID,
          },
        ],
      },
    })
    expect(answer).toEqual([
      { index: 0, outcome: ImportOutcome.CREATED },
      { index: 1, outcome: ImportOutcome.INVALID_CEDULA },
      { index: 2, outcome: ImportOutcome.ALREADY_REGISTERED },
    ])
  })

  it("refuses an outcome it does not know, and says «only the office» in the database's words", async () => {
    fetcher.mockResolvedValue([{ idx: 0, outcome: 'aprobada' }])
    await expect(registerPeopleBulk(event, [ROW])).rejects.toThrow()

    fetcher.mockRejectedValue(
      failure(403, { code: '42501', message: 'Solo la oficina importa personas.' }),
    )
    expect(await refusalOf(() => registerPeopleBulk(event, [ROW]))).toEqual({
      status: 403,
      data: { status: 'FORBIDDEN', message: 'Solo la oficina importa personas.' },
    })
  })
})

describe('resetAccess', () => {
  it('sends the digest of the new key for the person, never the key, with the caller\'s own token', async () => {
    fetcher.mockResolvedValue(null)

    await resetAccess(event, PERSON_ID, 'c'.repeat(64))

    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/reset_access')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
      body: { p_person_id: PERSON_ID, p_key_mac: 'c'.repeat(64) },
    })
  })

  it('puts a refusal in the words the database wrote', async () => {
    fetcher.mockRejectedValue(failure(403, { code: '42501', message: 'No puedes restablecer a esa persona.' }))

    expect(await refusalOf(() => resetAccess(event, PERSON_ID, 'c'.repeat(64)))).toEqual({
      status: 403,
      data: { status: 'FORBIDDEN', message: 'No puedes restablecer a esa persona.' },
    })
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
  can_retire: true,
  blocked: false,
  last_event: 'activada',
  last_event_at: '2026-12-03T10:00:00.000Z',
  can_reset: true,
  can_reinstate: false,
  can_move: false,
  has_linked_email: true,
  linked_email_mismatch: false,
  deletion_requested_at: '2026-12-05T10:00:00.000Z',
}

describe('listPeople', () => {
  it('asks for a page and one row more, and gives the row of each person with what the caller may do and no digest', async () => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, cedula_hmac: 'leaked' }])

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
          status: AccessStatus.ACTIVE,
          project: { id: PROJECT_ID, code: '0054', name: 'Magangué' },
          lastEvent: { kind: AccessEventKind.ACTIVATED, at: '2026-12-03T10:00:00.000Z' },
          canReset: true,
          canRetire: true,
          canReinstate: false,
          canMove: false,
          hasLinkedEmail: true,
          linkedEmailMismatch: false,
          deletionRequestedAt: '2026-12-05T10:00:00.000Z',
        },
      ],
    })
    expect(JSON.stringify(page)).not.toContain('leaked')
  })

  it.each([
    ['registrada', false, AccessStatus.REGISTERED],
    ['activo', false, AccessStatus.ACTIVE],
    ['activo', true, AccessStatus.BLOCKED],
    ['registrada', true, AccessStatus.BLOCKED],
    ['retirado', false, AccessStatus.RETIRED],
    ['retirado', true, AccessStatus.RETIRED],
  ])('names a person %s (locked: %s) %s', async (status, blocked, expected) => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, status, blocked }])

    expect((await listPeople(event, 1)).items[0]?.status).toBe(expected)
  })

  it.each([
    ['registrada', AccessEventKind.REGISTERED],
    ['activada', AccessEventKind.ACTIVATED],
    ['entro_en_otro_telefono', AccessEventKind.NEW_PHONE],
    ['bloqueada', AccessEventKind.LOCKED],
    ['clave_restablecida', AccessEventKind.RESET],
  ])('names the event %s %s', async (event_, kind) => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, last_event: event_ }])

    expect((await listPeople(event, 1)).items[0]?.lastEvent?.kind).toBe(kind)
  })

  it('reads a person imported with no project as one with none', async () => {
    fetcher.mockResolvedValue([
      { ...PERSON_ROW, project_id: null, project_code: null, project_name: null },
    ])

    expect((await listPeople(event, 1)).items[0]?.project).toBeNull()
  })

  it('says no event when there is none, and says there is more when the extra row comes', async () => {
    fetcher.mockResolvedValue([
      { ...PERSON_ROW, last_event: null, last_event_at: null },
      ...Array.from({ length: 50 }, () => PERSON_ROW),
    ])

    const page = await listPeople(event, 1)

    expect(page.items[0]?.lastEvent).toBeNull()
    expect(page.hasMore).toBe(true)
    expect(page.items).toHaveLength(50)
  })

  it('refuses a row that is not what the database promises', async () => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, role: 'admin' }])
    await expect(listPeople(event, 1)).rejects.toThrow()
    fetcher.mockResolvedValue([{ ...PERSON_ROW, last_event: 'algo' }])
    await expect(listPeople(event, 1)).rejects.toThrow()
  })
})

describe('retiring, reinstating and moving', () => {
  it('send the names of their arguments', async () => {
    fetcher.mockResolvedValue(null)

    await retirePerson(event, PERSON_ID)
    await reinstatePerson(event, PERSON_ID)
    await movePerson(event, PERSON_ID, PROJECT_ID)

    expect(
      fetcher.mock.calls.map(([path, options]) => [path, (options as { body: unknown }).body]),
    ).toEqual([
      ['/rest/v1/rpc/retire_person', { p_person_id: PERSON_ID }],
      ['/rest/v1/rpc/reinstate_person', { p_person_id: PERSON_ID }],
      ['/rest/v1/rpc/move_person', { p_person_id: PERSON_ID, p_project_id: PROJECT_ID }],
    ])
  })

  it('put a refusal in the words the database wrote', async () => {
    fetcher.mockRejectedValue(
      failure(403, { code: '42501', message: 'No puedes retirar a esa persona.' }),
    )

    expect(await refusalOf(() => retirePerson(event, PERSON_ID))).toEqual({
      status: 403,
      data: { status: 'FORBIDDEN', message: 'No puedes retirar a esa persona.' },
    })
  })
})

describe('the kill switch', () => {
  it('reads whether it is open', async () => {
    fetcher.mockResolvedValue([{ cedula_access_enabled: true }])

    expect(await loadAccessSwitch(event)).toEqual({ enabled: true })
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      query: { select: 'cedula_access_enabled', limit: 1 },
    })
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

describe('joining an email account', () => {
  it('sends the person and the email, and reads what became of it', async () => {
    fetcher.mockResolvedValue('unida')

    expect(await linkPersonAccount(event, PROJECT_ID, 'persona@prueba.test')).toBe('unida')
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/link_person_account')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
      body: { p_person_id: PROJECT_ID, p_email: 'persona@prueba.test' },
    })
  })

  it('refuses an outcome it does not know', async () => {
    fetcher.mockResolvedValue('quien sabe')
    await expect(linkPersonAccount(event, PROJECT_ID, 'persona@prueba.test')).rejects.toThrow()
  })

  it('tells «only the office» in the database’s words', async () => {
    fetcher.mockRejectedValue(failure(403, { code: '42501', message: 'Solo la oficina une cuentas.' }))
    expect(await refusalOf(() => linkPersonAccount(event, PROJECT_ID, 'persona@prueba.test'))).toMatchObject({
      status: 403,
      data: { message: 'Solo la oficina une cuentas.' },
    })
  })

  it('reads what became of a row’s email in an import, when it had one', async () => {
    fetcher.mockResolvedValue([
      { idx: 0, outcome: 'creada', email_outcome: 'cuenta_ya_unida' },
      { idx: 1, outcome: 'creada', email_outcome: null },
    ])
    const answer = await registerPeopleBulk(event, [
      { cedulaDigest: 'a'.repeat(64), cedulaLast4: '7890', name: 'Persona Uno', company: 'Solé', role: 'residente', projectId: undefined, email: 'uno@prueba.test' },
      { cedulaDigest: 'b'.repeat(64), cedulaLast4: '7891', name: 'Persona Dos', company: 'Solé', role: 'residente', projectId: undefined },
    ])

    expect(answer).toEqual([
      { index: 0, outcome: 'creada', emailOutcome: 'cuenta_ya_unida' },
      { index: 1, outcome: 'creada' },
    ])
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_rows: [{ email: 'uno@prueba.test' }, { email: null }] },
    })
  })
})

describe('taking an email account away', () => {
  it('sends the person, the email and the reason (or none), and reads what became of it', async () => {
    fetcher.mockResolvedValue([{ outcome: 'desunida', ended_assignments: 2 }])

    expect(await unlinkPersonAccount(event, PROJECT_ID, 'persona@prueba.test', 'Correo equivocado')).toEqual({
      outcome: 'desunida',
      endedAssignments: 2,
    })
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/unlink_person_account')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_person_id: PROJECT_ID, p_email: 'persona@prueba.test', p_reason: 'Correo equivocado' },
    })
    await unlinkPersonAccount(event, PROJECT_ID, 'persona@prueba.test', undefined)
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ body: { p_reason: null } })
  })

  it('refuses an outcome it does not know', async () => {
    fetcher.mockResolvedValue([{ outcome: 'quien sabe', ended_assignments: 0 }])
    await expect(unlinkPersonAccount(event, PROJECT_ID, 'persona@prueba.test', undefined)).rejects.toThrow()
  })
})

describe('erasing, changing a role, the filters and the keys of the day', () => {
  it('sends the filters of the list in the names the database knows, null when not asked', async () => {
    fetcher.mockResolvedValue([])
    await listPeople(event, 1, { q: 'gómez', status: 'registrada' as never })
    await listPeople(event, 1)
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_search: 'gómez', p_status: 'registrada', p_role: null, p_project: null },
    })
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ body: { p_search: null, p_status: null } })
  })

  it('erases and changes a role by the functions that do it, and reads the count of keys', async () => {
    const { erasePerson, changePersonRole, loadKeyQuota } = await import('./people-repository')
    fetcher.mockResolvedValue(null)
    await erasePerson(event, PROJECT_ID)
    await changePersonRole(event, PROJECT_ID, 'sst')
    expect(fetcher.mock.calls[0]?.[0]).toBe('/rest/v1/rpc/erase_person')
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ body: { p_person_id: PROJECT_ID, p_role: 'sst' } })

    fetcher.mockResolvedValue([{ used: 85, cap: 100 }])
    expect(await loadKeyQuota(event)).toEqual({ used: 85, cap: 100 })
  })
})
