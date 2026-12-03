import type { H3Event } from 'h3'
import type * as PeopleRepository from '~~/server/utils/people-repository'
import { isError } from 'h3'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AccessEventKind,
  AccessStatus,
  ClaimableRole,
  ImportOutcome,
  LinkOutcome,
  UnlinkOutcome,
} from '~/features/people/types'
import { UserRole } from '~/types/user'
import { apiError } from '~~/server/utils/api-error'
import { createPermissionGuard } from '~~/server/utils/guard'
import reinstate from './[id]/reinstate.post'
import changeRole from './[id]/change-role.post'
import erase from './[id]/erase.post'
import keyQuota from './key-quota.get'
import linkAccount from './[id]/link-account.post'
import unlinkAccount from './[id]/unlink-account.post'
import move from './[id]/move.post'
import resetAccess from './[id]/reset-access.post'
import retire from './[id]/retire.post'
import getAccess from './access-switch.get'
import putAccess from './access-switch.put'
import importPeople from './import.post'
import people from './index.get'
import register from './index.post'

// The doors of whoever registers people, from the request to the repository. The database is a stand-in; what each
// handler asks permission for, what it refuses and what it passes on are the real ones. Who the database lets do
// what is `access.sql`; that a handler asks at all is `endpoints.guard.test.ts`.

const repository = vi.hoisted(() => ({
  registerPerson: vi.fn<typeof PeopleRepository.registerPerson>(),
  registerPeopleBulk: vi.fn<typeof PeopleRepository.registerPeopleBulk>(),
  resetAccess: vi.fn<typeof PeopleRepository.resetAccess>(),
  listPeople: vi.fn<typeof PeopleRepository.listPeople>(),
  retirePerson: vi.fn<typeof PeopleRepository.retirePerson>(),
  reinstatePerson: vi.fn<typeof PeopleRepository.reinstatePerson>(),
  movePerson: vi.fn<typeof PeopleRepository.movePerson>(),
  linkPersonAccount: vi.fn<typeof PeopleRepository.linkPersonAccount>(),
  unlinkPersonAccount: vi.fn<typeof PeopleRepository.unlinkPersonAccount>(),
  erasePerson: vi.fn<typeof PeopleRepository.erasePerson>(),
  changePersonRole: vi.fn<typeof PeopleRepository.changePersonRole>(),
  loadKeyQuota: vi.fn<typeof PeopleRepository.loadKeyQuota>(),
  loadAccessSwitch: vi.fn<typeof PeopleRepository.loadAccessSwitch>(),
  setAccessEnabled: vi.fn<typeof PeopleRepository.setAccessEnabled>(),
}))
vi.mock('~~/server/utils/people-repository', () => repository)

const canary = vi.hoisted(() => ({ requirePepperCanary: vi.fn() }))
vi.mock('~~/server/utils/pepper-canary', () => canary)

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

const PERSON = '00000000-0000-4000-8000-00000000000a'
const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const PEPPER = 'pimienta-de-prueba-de-al-menos-treinta-y-dos-caracteres'

let body: unknown = null
let query: Record<string, unknown> = {}
let headers: Record<string, string> = {}
let responseHeaders: Record<string, string> = {}
const setResponseStatus = vi.fn()
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseStatus', setResponseStatus)
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  responseHeaders[name.toLowerCase()] = value
})
vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: PEPPER }))

function eventFor(role: string, id?: string) {
  const user = { id: 'caller-id', role }
  return {
    context: {
      requirePermission: createPermissionGuard(() => user as never),
      user,
      accessToken: 'token',
      params: id === undefined ? {} : { id },
    },
  } as unknown as H3Event
}

async function refusal(run: () => unknown): Promise<{ status: number; data: unknown }> {
  try {
    await run()
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, data: err.data as unknown }
  }
  throw new Error('it did not refuse')
}

async function statusOf(run: () => unknown): Promise<number> {
  try {
    await run()
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

const REGISTERED_PERSON = {
  person: {
    id: PERSON,
    name: 'Ana Pérez',
    cedulaLast4: '3456',
    company: 'Solé',
    role: ClaimableRole.STOREKEEPER,
    status: AccessStatus.REGISTERED,
    project: { id: PROJECT, code: '0054', name: 'Magangué' },
    lastEvent: { kind: AccessEventKind.REGISTERED, at: '2026-12-04T09:00:00.000Z' },
    canReset: true,
    canRetire: true,
    canReinstate: false,
    canMove: false,
    hasLinkedEmail: false,
    linkedEmailMismatch: false,
    deletionRequestedAt: null,
  },
}

const REGISTER_BODY = {
  projectId: PROJECT,
  cedula: '52.123.456',
  name: '  Ana Pérez ',
  company: ' Solé ',
  role: 'almacenista',
}

beforeEach(() => {
  for (const mock of Object.values(repository)) mock.mockReset()
  logged.error.mockClear()
  setResponseStatus.mockReset()
  body = null
  query = {}
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
})

describe('who is let through each door', () => {
  const RESIDENT_AND_OFFICE = [UserRole.ADMIN, UserRole.RESIDENT]
  const OFFICE = [UserRole.ADMIN]
  const PAGE = { items: [], hasMore: false }
  const DOORS: Array<
    [string, (event: H3Event) => unknown, string | undefined, UserRole[], () => void]
  > = [
    [
      'GET people',
      people,
      undefined,
      RESIDENT_AND_OFFICE,
      () => repository.listPeople.mockResolvedValue(PAGE),
    ],
    [
      'POST people',
      register,
      undefined,
      RESIDENT_AND_OFFICE,
      () => {
        body = REGISTER_BODY
        repository.registerPerson.mockResolvedValue({ registered: REGISTERED_PERSON })
      },
    ],
    [
      'POST import',
      importPeople,
      undefined,
      RESIDENT_AND_OFFICE,
      () => {
        body = {
          rows: [{ cedula: '52123456', name: 'Ana Pérez', company: 'Solé', role: 'almacenista' }],
        }
        repository.registerPeopleBulk.mockResolvedValue([
          { index: 0, outcome: ImportOutcome.CREATED },
        ])
      },
    ],
    [
      'POST reset-access',
      resetAccess,
      PERSON,
      RESIDENT_AND_OFFICE,
      () => repository.resetAccess.mockResolvedValue(undefined),
    ],
    ['POST retire', retire, PERSON, RESIDENT_AND_OFFICE, () => undefined],
    ['POST reinstate', reinstate, PERSON, OFFICE, () => undefined],
    ['POST move', move, PERSON, OFFICE, () => (body = { projectId: PROJECT })],
    [
      'POST link-account',
      linkAccount,
      PERSON,
      OFFICE,
      () => {
        body = { email: 'persona@prueba.test' }
        repository.linkPersonAccount.mockResolvedValue(LinkOutcome.LINKED)
      },
    ],
    [
      'POST unlink-account',
      unlinkAccount,
      PERSON,
      OFFICE,
      () => {
        body = { email: 'persona@prueba.test' }
        repository.unlinkPersonAccount.mockResolvedValue({ outcome: UnlinkOutcome.UNLINKED, endedAssignments: 2 })
      },
    ],
    ['POST erase', erase, PERSON, OFFICE, () => repository.erasePerson.mockResolvedValue(undefined)],
    [
      'POST change-role',
      changeRole,
      PERSON,
      OFFICE,
      () => {
        body = { role: 'sst' }
        repository.changePersonRole.mockResolvedValue(undefined)
      },
    ],
    [
      'GET key-quota',
      keyQuota,
      undefined,
      RESIDENT_AND_OFFICE,
      () => repository.loadKeyQuota.mockResolvedValue({ used: 3, cap: 100 }),
    ],
    ['GET access', getAccess, undefined, OFFICE, () => undefined],
    ['PUT access', putAccess, undefined, OFFICE, () => (body = { enabled: true })],
  ]
  const EVERY_ROLE: string[] = [...Object.values(UserRole), '', 'jefe_de_algo']

  it.each(DOORS)('%s', async (_name, handler, id, allowed, arrange) => {
    for (const role of EVERY_ROLE) {
      for (const mock of Object.values(repository)) mock.mockReset()
      arrange()

      const code = await statusOf(() => handler(eventFor(role, id)))

      if (allowed.includes(role as UserRole)) {
        expect(code, `${role} is let through`).toBe(200)
      } else {
        expect(code, `${role} is refused`).toBe(403)
        for (const mock of Object.values(repository)) expect(mock).not.toHaveBeenCalled()
      }
    }
  })

  it('every door answers 401 to a request with no session at all', async () => {
    for (const [, handler, id] of DOORS) {
      const event = {
        context: {
          requirePermission: createPermissionGuard(() => null),
          params: id === undefined ? {} : { id },
        },
      } as unknown as H3Event

      expect(await statusOf(() => handler(event))).toBe(401)
    }
  })
})

describe('POST /api/people', () => {
  it('registers with the digest of the cédula, never the cédula, and answers her row and the key once, to be kept by no cache', async () => {
    repository.registerPerson.mockResolvedValue({ registered: REGISTERED_PERSON })
    body = REGISTER_BODY
    const event = eventFor(UserRole.RESIDENT)

    const answer = await register(event)

    expect(answer).toEqual({ activationKey: expect.stringMatching(/^[0-9]{8}$/), person: REGISTERED_PERSON.person })
    // The key is the route's: the database was given only its digest, and the key is nowhere else.
    expect(repository.registerPerson.mock.calls[0]?.[1].keyMac).toBe(
      createHmac('sha256', PEPPER).update(`key:${answer.activationKey}`).digest('hex'),
    )
    expect(JSON.stringify(repository.registerPerson.mock.calls)).not.toContain(answer.activationKey)
    expect(repository.registerPerson).toHaveBeenCalledExactlyOnceWith(event, {
      projectId: PROJECT,
      cedulaDigest: createHmac('sha256', PEPPER).update('52123456').digest('hex'),
      cedulaLast4: '3456',
      name: 'Ana Pérez',
      company: 'Solé',
      role: ClaimableRole.STOREKEEPER,
      keyMac: expect.stringMatching(/^[0-9a-f]{64}$/),
      callerIsOffice: false,
    })
    expect(JSON.stringify(repository.registerPerson.mock.calls)).not.toContain('52.123.456')
    expect(JSON.stringify(repository.registerPerson.mock.calls)).not.toContain('52123456')
    expect(responseHeaders['cache-control']).toBe('no-store')
    expect(logged.error).not.toHaveBeenCalled()
  })

  it('tells the repository whether the caller is the office, which is the one who moves people', async () => {
    repository.registerPerson.mockResolvedValue({ registered: REGISTERED_PERSON })
    body = REGISTER_BODY

    await register(eventFor(UserRole.ADMIN))

    expect(repository.registerPerson.mock.calls[0]?.[1].callerIsOffice).toBe(true)
  })

  it('answers a cédula that already is a person with a 409 that says where, for whoever the database lets know, and no key', async () => {
    repository.registerPerson.mockResolvedValue({
      already: { personId: PERSON, projectName: 'Magangué', status: null },
    })
    body = REGISTER_BODY

    const { status, data } = await refusal(() => register(eventFor(UserRole.ADMIN)))

    expect(status).toBe(409)
    expect(data).toEqual({
      status: 'CONFLICT',
      message: 'Esa cédula ya está registrada en Magangué.',
      payload: {
        outcome: 'ya_registrada',
        personId: PERSON,
        projectName: 'Magangué',
        status: null,
      },
    })
    expect(JSON.stringify(data)).not.toContain('activationKey')
  })

  it('says only that it exists when the database hides where', async () => {
    repository.registerPerson.mockResolvedValue({
      already: { personId: null, projectName: null, status: null },
    })
    body = REGISTER_BODY

    const { data } = await refusal(() => register(eventFor(UserRole.RESIDENT)))

    expect(data).toMatchObject({
      message: 'Esa cédula ya está registrada.',
      payload: { projectName: null },
    })
  })

  it('reads a cédula typed with a leading zero as the same person', async () => {
    repository.registerPerson.mockResolvedValue({ registered: REGISTERED_PERSON })
    body = REGISTER_BODY
    await register(eventFor(UserRole.ADMIN))
    body = { ...REGISTER_BODY, cedula: '052123456' }
    await register(eventFor(UserRole.ADMIN))

    const digests = repository.registerPerson.mock.calls.map(([, input]) => input.cedulaDigest)
    expect(digests[1]).toBe(digests[0])
  })

  it('refuses what is not a registration, before the database sees it', async () => {
    for (const bad of [
      null,
      {},
      { ...REGISTER_BODY, role: 'admin' },
      { ...REGISTER_BODY, role: 'coordinador' },
      { ...REGISTER_BODY, projectId: 'magangue' },
      { ...REGISTER_BODY, name: 'A' },
      { ...REGISTER_BODY, name: 'x'.repeat(121) },
      { ...REGISTER_BODY, company: '   ' },
      { ...REGISTER_BODY, company: 'x'.repeat(81) },
      { ...REGISTER_BODY, cedula: '1234' },
      { ...REGISTER_BODY, cedula: 'E1234567' },
      { ...REGISTER_BODY, cedula: '00000' },
    ]) {
      body = bad
      expect(await statusOf(() => register(eventFor(UserRole.ADMIN))), JSON.stringify(bad)).toBe(
        400,
      )
    }
    headers = {}
    body = REGISTER_BODY
    expect(await statusOf(() => register(eventFor(UserRole.ADMIN)))).toBe(400)
    expect(repository.registerPerson).not.toHaveBeenCalled()
  })

  it('without a pepper it answers 500 and registers no one', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: '' }))
    body = REGISTER_BODY

    expect(await statusOf(() => register(eventFor(UserRole.ADMIN)))).toBe(500)
    expect(repository.registerPerson).not.toHaveBeenCalled()
    vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: PEPPER }))
  })
})

describe('POST /api/people/import', () => {
  const ROWS = [
    {
      cedula: '52.123.456',
      name: 'Persona Uno',
      company: 'Solé',
      role: 'almacenista',
      projectId: PROJECT,
    },
    { cedula: 'E1234567', name: 'Persona Dos', company: 'Solé', role: 'almacenista' },
    { cedula: '73519264', name: 'Persona Tres', company: 'Solé', role: 'coordinador' },
  ]

  it('sends each row with its digest — or none when it is no cédula — and answers one outcome per row, in order', async () => {
    repository.registerPeopleBulk.mockResolvedValue([
      { index: 0, outcome: ImportOutcome.CREATED },
      { index: 1, outcome: ImportOutcome.INVALID_CEDULA },
      { index: 2, outcome: ImportOutcome.INVALID_ROLE },
    ])
    body = { rows: ROWS }
    const event = eventFor(UserRole.ADMIN)

    const answer = await importPeople(event)

    expect(answer).toEqual({
      results: [
        { index: 0, outcome: 'creada' },
        { index: 1, outcome: 'cedula_invalida' },
        { index: 2, outcome: 'rol_invalido' },
      ],
    })
    const sent = repository.registerPeopleBulk.mock.calls[0]?.[1]
    expect(sent?.[0]).toEqual({
      cedulaDigest: createHmac('sha256', PEPPER).update('52123456').digest('hex'),
      cedulaLast4: '3456',
      name: 'Persona Uno',
      company: 'Solé',
      role: 'almacenista',
      projectId: PROJECT,
    })
    expect(sent?.[1]).toMatchObject({ cedulaDigest: null, cedulaLast4: null, projectId: undefined })
    expect(sent?.[2]).toMatchObject({ role: 'coordinador' })
    expect(JSON.stringify(sent)).not.toMatch(/52\.123|52123456|73519264/)
  })

  it('answers nothing but the place and the outcome, and no key', async () => {
    repository.registerPeopleBulk.mockResolvedValue([{ index: 0, outcome: ImportOutcome.CREATED }])
    body = { rows: [ROWS[0]] }

    const answer = await importPeople(eventFor(UserRole.ADMIN))

    expect(JSON.stringify(answer)).not.toMatch(/Persona|cedula|52123456|activationKey|[0-9a-f]{64}/)
    expect(Object.keys(answer)).toEqual(['results'])
  })

  it('refuses a list of the wrong shape or size whole, and a body that is not JSON', async () => {
    const row = { cedula: '52123456', name: 'Persona Uno', company: 'Solé', role: 'almacenista' }
    for (const bad of [
      null,
      {},
      { rows: [] },
      { rows: 'x' },
      { rows: [{ cedula: 1 }] },
      { rows: Array.from({ length: 301 }, () => row) },
      { rows: [{ ...row, name: 'x'.repeat(301) }] },
    ]) {
      body = bad
      expect(
        await statusOf(() => importPeople(eventFor(UserRole.ADMIN))),
        JSON.stringify(bad).slice(0, 40),
      ).toBe(400)
    }
    headers = {}
    body = { rows: [row] }
    expect(await statusOf(() => importPeople(eventFor(UserRole.ADMIN)))).toBe(400)
    expect(repository.registerPeopleBulk).not.toHaveBeenCalled()
  })

  it('takes exactly three hundred rows', async () => {
    const row = { cedula: '52123456', name: 'Persona Uno', company: 'Solé', role: 'almacenista' }
    repository.registerPeopleBulk.mockResolvedValue([])
    body = { rows: Array.from({ length: 300 }, () => row) }

    expect(await statusOf(() => importPeople(eventFor(UserRole.ADMIN)))).toBe(200)
  })

  it('without a pepper it answers 500 and imports no one', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: '' }))
    body = { rows: [ROWS[0]] }

    expect(await statusOf(() => importPeople(eventFor(UserRole.ADMIN)))).toBe(500)
    expect(repository.registerPeopleBulk).not.toHaveBeenCalled()
    vi.stubGlobal('useRuntimeConfig', () => ({ cedulaPepper: PEPPER }))
  })

  it('a resident is let in by the permission and told «only the office» by the database', async () => {
    repository.registerPeopleBulk.mockRejectedValue(
      Object.assign(
        createError({
          statusCode: 403,
          data: { status: 'FORBIDDEN', message: 'Solo la oficina importa personas.' },
        }),
      ),
    )
    body = { rows: [ROWS[0]] }

    expect(await statusOf(() => importPeople(eventFor(UserRole.RESIDENT)))).toBe(403)
  })
})

describe('GET /api/people', () => {
  it('reads the first page when none is named, and the page asked for', async () => {
    repository.listPeople.mockResolvedValue({ items: [], hasMore: false })
    const event = eventFor(UserRole.RESIDENT)

    await people(event)
    expect(repository.listPeople).toHaveBeenLastCalledWith(event, 1, {})
    query = { page: '2' }
    await people(event)
    expect(repository.listPeople).toHaveBeenLastCalledWith(event, 2, {})
  })

  it.each(['0', 'x'])('refuses the page %s', async (page) => {
    query = { page }

    expect(await statusOf(() => people(eventFor(UserRole.ADMIN)))).toBe(400)
    expect(repository.listPeople).not.toHaveBeenCalled()
  })
})

describe('POST /api/people/[id]/reset-access', () => {
  it('answers the new key once, to be kept by no cache, and logs nothing', async () => {
    repository.resetAccess.mockResolvedValue(undefined)
    const event = eventFor(UserRole.RESIDENT, PERSON)

    const answer = await resetAccess(event)

    // The server makes the key, shows it once, and the database is given only its digest.
    expect(answer.activationKey).toMatch(/^[0-9]{8}$/)
    expect(repository.resetAccess).toHaveBeenCalledExactlyOnceWith(
      event,
      PERSON,
      createHmac('sha256', PEPPER).update(`key:${answer.activationKey}`).digest('hex'),
    )
    expect(JSON.stringify(repository.resetAccess.mock.calls)).not.toContain(answer.activationKey)
    expect(responseHeaders['cache-control']).toBe('no-store')
    expect(logged.error).not.toHaveBeenCalled()
  })

  it("refuses what is not a person's id", async () => {
    expect(
      await statusOf(() => resetAccess(eventFor(UserRole.ADMIN, '1; drop table people'))),
    ).toBe(400)
    expect(repository.resetAccess).not.toHaveBeenCalled()
  })
})

describe('retiring, reinstating and moving', () => {
  it('retire and reinstate the person named and answer with nothing', async () => {
    const retiring = eventFor(UserRole.RESIDENT, PERSON)
    await expect(retire(retiring)).resolves.toBeNull()
    expect(repository.retirePerson).toHaveBeenCalledExactlyOnceWith(retiring, PERSON)

    const reinstating = eventFor(UserRole.ADMIN, PERSON)
    await expect(reinstate(reinstating)).resolves.toBeNull()
    expect(repository.reinstatePerson).toHaveBeenCalledExactlyOnceWith(reinstating, PERSON)
    expect(setResponseStatus).toHaveBeenCalledTimes(2)
  })

  it('move takes the project, and refuses what is not one', async () => {
    body = { projectId: PROJECT }
    const event = eventFor(UserRole.ADMIN, PERSON)

    await expect(move(event)).resolves.toBeNull()
    expect(repository.movePerson).toHaveBeenCalledExactlyOnceWith(event, PERSON, PROJECT)

    for (const bad of [{ projectId: 'la de magangué' }, {}, null]) {
      body = bad
      expect(await statusOf(() => move(eventFor(UserRole.ADMIN, PERSON)))).toBe(400)
    }
    expect(repository.movePerson).toHaveBeenCalledOnce()
  })

  it("refuses what is not a person's id", async () => {
    expect(await statusOf(() => retire(eventFor(UserRole.ADMIN, '1; drop table people')))).toBe(400)
    expect(await statusOf(() => reinstate(eventFor(UserRole.ADMIN, 'x')))).toBe(400)
    expect(repository.retirePerson).not.toHaveBeenCalled()
    expect(repository.reinstatePerson).not.toHaveBeenCalled()
  })

  it('a resident never reinstates or moves', async () => {
    body = { projectId: PROJECT }

    expect(await statusOf(() => reinstate(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
    expect(await statusOf(() => move(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
  })
})

describe('POST /api/people/[id]/link-account', () => {
  it('joins the person to the email account and answers with nothing', async () => {
    repository.linkPersonAccount.mockResolvedValue(LinkOutcome.LINKED)
    body = { email: '  Persona@Prueba.test ' }
    const event = eventFor(UserRole.ADMIN, PERSON)

    await expect(linkAccount(event)).resolves.toBeNull()
    expect(repository.linkPersonAccount).toHaveBeenCalledExactlyOnceWith(event, PERSON, 'Persona@Prueba.test')
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it.each([
    [LinkOutcome.UNKNOWN_ACCOUNT, 404, 'No hay una cuenta con ese correo.'],
    [LinkOutcome.PERSON_NOT_FOUND, 404, 'Esa persona no existe.'],
    [LinkOutcome.ACCOUNT_TAKEN, 409, 'Esa cuenta ya está unida a otra persona.'],
  ])('says %s in its own words and with its own status', async (outcome, status, message) => {
    repository.linkPersonAccount.mockResolvedValue(outcome)
    body = { email: 'persona@prueba.test' }

    expect(await refusal(() => linkAccount(eventFor(UserRole.ADMIN, PERSON)))).toMatchObject({
      status,
      data: { message },
    })
  })

  it('refuses what is not an email or not a person, before the database sees it', async () => {
    for (const bad of [{ email: 'sin arroba' }, { email: '' }, {}, null]) {
      body = bad
      expect(await statusOf(() => linkAccount(eventFor(UserRole.ADMIN, PERSON)))).toBe(400)
    }
    body = { email: 'persona@prueba.test' }
    expect(await statusOf(() => linkAccount(eventFor(UserRole.ADMIN, 'no es un id')))).toBe(400)
    expect(repository.linkPersonAccount).not.toHaveBeenCalled()
  })

  it('a resident never joins accounts', async () => {
    body = { email: 'persona@prueba.test' }
    expect(await statusOf(() => linkAccount(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
  })
})

describe('POST /api/people/[id]/unlink-account', () => {
  it('takes the account away with the reason, and answers with nothing', async () => {
    repository.unlinkPersonAccount.mockResolvedValue({ outcome: UnlinkOutcome.UNLINKED, endedAssignments: 2 })
    body = { email: 'persona@prueba.test', reason: ' Correo equivocado ' }
    const event = eventFor(UserRole.ADMIN, PERSON)

    await expect(unlinkAccount(event)).resolves.toEqual({ endedAssignments: 2 })
    expect(repository.unlinkPersonAccount).toHaveBeenCalledExactlyOnceWith(event, PERSON, 'persona@prueba.test', 'Correo equivocado')
  })

  it.each([
    [UnlinkOutcome.PERSON_NOT_FOUND, 404],
    [UnlinkOutcome.NOT_LINKED, 404],
    [UnlinkOutcome.REASON_REQUIRED, 400],
  ])('says %s with its own status', async (outcome, status) => {
    repository.unlinkPersonAccount.mockResolvedValue({ outcome, endedAssignments: 0 })
    body = { email: 'persona@prueba.test' }

    expect(await statusOf(() => unlinkAccount(eventFor(UserRole.ADMIN, PERSON)))).toBe(status)
  })

  it('refuses what is not an email or a reason that is too long, and a resident', async () => {
    for (const bad of [{ email: 'sin arroba' }, { email: 'a@b.test', reason: 'x'.repeat(201) }, null]) {
      body = bad
      expect(await statusOf(() => unlinkAccount(eventFor(UserRole.ADMIN, PERSON)))).toBe(400)
    }
    body = { email: 'persona@prueba.test' }
    expect(await statusOf(() => unlinkAccount(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
    expect(repository.unlinkPersonAccount).not.toHaveBeenCalled()
  })

  it('a link the database finds not allowed is a 409 in its own words', async () => {
    repository.linkPersonAccount.mockResolvedValue(LinkOutcome.NOT_ALLOWED)
    body = { email: 'persona@prueba.test' }
    expect(await refusal(() => linkAccount(eventFor(UserRole.ADMIN, PERSON)))).toMatchObject({ status: 409 })
  })
})

describe('the import and the email of a row', () => {
  it('passes the email of a row to the repository and gives back what became of it, only for the rows that had one', async () => {
    repository.registerPeopleBulk.mockResolvedValue([
      { index: 0, outcome: ImportOutcome.CREATED, emailOutcome: LinkOutcome.UNKNOWN_ACCOUNT },
      { index: 1, outcome: ImportOutcome.CREATED },
    ])
    body = {
      rows: [
        { cedula: '52123456', name: 'Persona Uno', company: 'Solé', role: 'residente', email: 'uno@prueba.test' },
        { cedula: '73519264', name: 'Persona Dos', company: 'Solé', role: 'residente' },
      ],
    }

    const answer = await importPeople(eventFor(UserRole.ADMIN))

    expect(answer.results).toEqual([
      { index: 0, outcome: 'creada', emailOutcome: 'cuenta_desconocida' },
      { index: 1, outcome: 'creada' },
    ])
    expect(repository.registerPeopleBulk.mock.calls[0]?.[1][0]).toMatchObject({ email: 'uno@prueba.test' })
    expect(repository.registerPeopleBulk.mock.calls[0]?.[1][1]).toMatchObject({ email: undefined })
  })
})

describe('a server whose pepper is not the database\'s', () => {
  it('registers, imports and hands out keys for nobody: it fails closed before the database is asked', async () => {
    const mismatch = apiError('SERVER_ERROR', 'pepper')
    canary.requirePepperCanary.mockRejectedValue(mismatch)
    body = REGISTER_BODY

    expect(await statusOf(() => register(eventFor(UserRole.ADMIN)))).toBe(500)
    body = { rows: [{ cedula: '52123456', name: 'Ana Pérez', company: 'Solé', role: 'almacenista' }] }
    expect(await statusOf(() => importPeople(eventFor(UserRole.ADMIN)))).toBe(500)
    expect(await statusOf(() => resetAccess(eventFor(UserRole.ADMIN, PERSON)))).toBe(500)
    expect(repository.registerPerson).not.toHaveBeenCalled()
    expect(repository.registerPeopleBulk).not.toHaveBeenCalled()
    expect(repository.resetAccess).not.toHaveBeenCalled()
    canary.requirePepperCanary.mockReset()
  })
})

describe('erasing, changing a role and the filters of the list', () => {
  it('erase and change-role take the person named, answer with nothing, and a resident does neither', async () => {
    const erasing = eventFor(UserRole.ADMIN, PERSON)
    await expect(erase(erasing)).resolves.toBeNull()
    expect(repository.erasePerson).toHaveBeenCalledExactlyOnceWith(erasing, PERSON)

    body = { role: 'sst' }
    const changing = eventFor(UserRole.ADMIN, PERSON)
    await expect(changeRole(changing)).resolves.toBeNull()
    expect(repository.changePersonRole).toHaveBeenCalledExactlyOnceWith(changing, PERSON, 'sst')

    expect(await statusOf(() => erase(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
    expect(await statusOf(() => changeRole(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
    for (const bad of [{ role: 'admin' }, {}, null]) {
      body = bad
      expect(await statusOf(() => changeRole(eventFor(UserRole.ADMIN, PERSON)))).toBe(400)
    }
    expect(await statusOf(() => erase(eventFor(UserRole.ADMIN, 'no es un id')))).toBe(400)
  })

  it('the list passes the search and the filters on, and refuses what is not one', async () => {
    repository.listPeople.mockResolvedValue({ items: [], hasMore: false })
    query = { page: '2', q: ' Gómez ', status: 'registrada', role: 'sst', projectId: PROJECT }
    const event = eventFor(UserRole.ADMIN)
    await people(event)
    expect(repository.listPeople).toHaveBeenCalledExactlyOnceWith(event, 2, {
      q: 'Gómez',
      status: 'registrada',
      role: 'sst',
      projectId: PROJECT,
    })

    for (const bad of [{ status: 'borrada' }, { role: 'admin' }, { projectId: 'x' }, { q: 'x'.repeat(81) }]) {
      query = bad
      expect(await statusOf(() => people(eventFor(UserRole.ADMIN)))).toBe(400)
    }
    query = {}
  })

  it('the keys of the day are the caller’s own count', async () => {
    repository.loadKeyQuota.mockResolvedValue({ used: 85, cap: 100 })
    await expect(keyQuota(eventFor(UserRole.RESIDENT))).resolves.toEqual({ used: 85, cap: 100 })
  })
})

describe('the kill switch', () => {
  it('reads it for the office, and sets it by one boolean', async () => {
    const state = { enabled: false }
    repository.loadAccessSwitch.mockResolvedValue(state)
    await expect(getAccess(eventFor(UserRole.ADMIN))).resolves.toEqual(state)

    body = { enabled: true }
    const event = eventFor(UserRole.ADMIN)
    await expect(putAccess(event)).resolves.toBeNull()
    expect(repository.setAccessEnabled).toHaveBeenCalledExactlyOnceWith(event, true)

    for (const bad of [{ enabled: 'sí' }, {}, null]) {
      body = bad
      expect(await statusOf(() => putAccess(eventFor(UserRole.ADMIN)))).toBe(400)
    }
    expect(repository.setAccessEnabled).toHaveBeenCalledOnce()
  })
})
