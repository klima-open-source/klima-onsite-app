import type { H3Event } from 'h3'
import type * as PeopleRepository from '~~/server/utils/people-repository'
import { isError } from 'h3'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClaimableRole, RegisterOutcome } from '~/features/people/types'
import { UserRole } from '~/types/user'
import { createPermissionGuard } from '~~/server/utils/guard'
import reinstate from './[id]/reinstate.post'
import move from './[id]/move.post'
import resetAccess from './[id]/reset-access.post'
import retire from './[id]/retire.post'
import getAccess from './access.get'
import putAccess from './access.put'
import people from './index.get'
import register from './index.post'

// The doors of whoever registers people, from the request to the repository. The database is a stand-in; what each
// handler asks permission for, what it refuses and what it passes on are the real ones. Who the database lets do
// what is `access.sql`; that a handler asks at all is `endpoints.guard.test.ts`.

const repository = vi.hoisted(() => ({
  registerPerson: vi.fn<typeof PeopleRepository.registerPerson>(),
  resetAccess: vi.fn<typeof PeopleRepository.resetAccess>(),
  listPeople: vi.fn<typeof PeopleRepository.listPeople>(),
  retirePerson: vi.fn<typeof PeopleRepository.retirePerson>(),
  reinstatePerson: vi.fn<typeof PeopleRepository.reinstatePerson>(),
  movePerson: vi.fn<typeof PeopleRepository.movePerson>(),
  loadAccessSwitch: vi.fn<typeof PeopleRepository.loadAccessSwitch>(),
  setAccessEnabled: vi.fn<typeof PeopleRepository.setAccessEnabled>(),
}))
vi.mock('~~/server/utils/people-repository', () => repository)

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

async function statusOf(run: () => unknown): Promise<number> {
  try {
    await run()
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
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
  const DOORS: Array<[string, (event: H3Event) => unknown, string | undefined, UserRole[], () => void]> = [
    ['GET people', people, undefined, RESIDENT_AND_OFFICE, () => repository.listPeople.mockResolvedValue(PAGE)],
    ['POST people', register, undefined, RESIDENT_AND_OFFICE, () => {
      body = REGISTER_BODY
      repository.registerPerson.mockResolvedValue({ outcome: RegisterOutcome.REGISTERED, personId: PERSON, activationKey: 'K7M2QX9A', existing: null })
    }],
    ['POST reset-access', resetAccess, PERSON, RESIDENT_AND_OFFICE, () => repository.resetAccess.mockResolvedValue('K7M2QX9A')],
    ['POST retire', retire, PERSON, RESIDENT_AND_OFFICE, () => undefined],
    ['POST reinstate', reinstate, PERSON, OFFICE, () => undefined],
    ['POST move', move, PERSON, OFFICE, () => (body = { projectId: PROJECT })],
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
        context: { requirePermission: createPermissionGuard(() => null), params: id === undefined ? {} : { id } },
      } as unknown as H3Event

      expect(await statusOf(() => handler(event))).toBe(401)
    }
  })
})

describe('POST /api/people', () => {
  it('registers with the digest of the cédula, never the cédula, and answers the key once, to be kept by no cache', async () => {
    repository.registerPerson.mockResolvedValue({
      outcome: RegisterOutcome.REGISTERED,
      personId: PERSON,
      activationKey: 'K7M2QX9A',
      existing: null,
    })
    body = REGISTER_BODY
    const event = eventFor(UserRole.RESIDENT)

    const answer = await register(event)

    expect(answer).toEqual({ outcome: 'registrada', personId: PERSON, activationKey: 'K7M2QX9A', existing: null })
    expect(repository.registerPerson).toHaveBeenCalledExactlyOnceWith(event, {
      projectId: PROJECT,
      cedulaDigest: createHmac('sha256', PEPPER).update('52123456').digest('hex'),
      cedulaLast4: '3456',
      name: 'Ana Pérez',
      company: 'Solé',
      role: ClaimableRole.STOREKEEPER,
    })
    expect(JSON.stringify(repository.registerPerson.mock.calls)).not.toContain('52.123.456')
    expect(JSON.stringify(repository.registerPerson.mock.calls)).not.toContain('52123456')
    expect(responseHeaders['cache-control']).toBe('no-store')
    expect(logged.error).not.toHaveBeenCalled()
  })

  it('answers where a cédula already is, with no key', async () => {
    const existing = { outcome: RegisterOutcome.ALREADY_REGISTERED, personId: PERSON, activationKey: null, existing: null }
    repository.registerPerson.mockResolvedValue(existing)
    body = REGISTER_BODY

    expect(await register(eventFor(UserRole.ADMIN))).toEqual(existing)
  })

  it('reads a cédula typed with a leading zero as the same person', async () => {
    repository.registerPerson.mockResolvedValue({ outcome: RegisterOutcome.REGISTERED, personId: PERSON, activationKey: 'K7M2QX9A', existing: null })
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
      expect(await statusOf(() => register(eventFor(UserRole.ADMIN))), JSON.stringify(bad)).toBe(400)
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

describe('GET /api/people', () => {
  it('reads the first page when none is named, and the page asked for', async () => {
    repository.listPeople.mockResolvedValue({ items: [], hasMore: false })
    const event = eventFor(UserRole.RESIDENT)

    await people(event)
    expect(repository.listPeople).toHaveBeenLastCalledWith(event, 1)
    query = { page: '2' }
    await people(event)
    expect(repository.listPeople).toHaveBeenLastCalledWith(event, 2)
  })

  it.each(['0', 'x'])('refuses the page %s', async (page) => {
    query = { page }

    expect(await statusOf(() => people(eventFor(UserRole.ADMIN)))).toBe(400)
    expect(repository.listPeople).not.toHaveBeenCalled()
  })
})

describe('POST /api/people/[id]/reset-access', () => {
  it('answers the new key once, to be kept by no cache, and logs nothing', async () => {
    repository.resetAccess.mockResolvedValue('Z3N8MP4Q')
    const event = eventFor(UserRole.RESIDENT, PERSON)

    await expect(resetAccess(event)).resolves.toEqual({ activationKey: 'Z3N8MP4Q' })
    expect(repository.resetAccess).toHaveBeenCalledExactlyOnceWith(event, PERSON)
    expect(responseHeaders['cache-control']).toBe('no-store')
    expect(logged.error).not.toHaveBeenCalled()
  })

  it('refuses what is not a person\'s id', async () => {
    expect(await statusOf(() => resetAccess(eventFor(UserRole.ADMIN, '1; drop table people')))).toBe(400)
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

  it('refuses what is not a person\'s id', async () => {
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

describe('the kill switch', () => {
  it('reads it for the office, and sets it by one boolean', async () => {
    const state = { enabled: false, updatedBy: 'Darío Admin', updatedAt: '2026-12-04T09:00:00.000Z' }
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
