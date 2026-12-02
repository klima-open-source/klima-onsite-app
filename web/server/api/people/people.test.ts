import type { H3Event } from 'h3'
import type * as PeopleRepository from '~~/server/utils/people-repository'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClaimableRole } from '~/features/people/types'
import { UserRole } from '~/types/user'
import { createPermissionGuard } from '~~/server/utils/guard'
import claims from './claims.get'
import people from './index.get'
import approve from './claims/[id]/approve.post'
import reject from './claims/[id]/reject.post'
import reinstate from './[id]/reinstate.post'
import retire from './[id]/retire.post'
import getJoinCode from './join-code.get'
import rotateJoinCode from './join-code.post'
import limits from './limits.put'
import getSettings from './settings.get'
import putSettings from './settings.put'

// The approvers' doors, from the request to the repository. The database is a stand-in; what each handler asks
// permission for, what it refuses and what it passes on are the real ones. Who the database lets decide what is
// `access.sql`; that a handler asks at all is `endpoints.guard.test.ts`.

const repository = vi.hoisted(() => ({
  listPendingClaims: vi.fn<typeof PeopleRepository.listPendingClaims>(),
  approveClaim: vi.fn<typeof PeopleRepository.approveClaim>(),
  rejectClaim: vi.fn<typeof PeopleRepository.rejectClaim>(),
  listPeople: vi.fn<typeof PeopleRepository.listPeople>(),
  retirePerson: vi.fn<typeof PeopleRepository.retirePerson>(),
  reinstatePerson: vi.fn<typeof PeopleRepository.reinstatePerson>(),
  rotateJoinCode: vi.fn<typeof PeopleRepository.rotateJoinCode>(),
  joinCodeStatus: vi.fn<typeof PeopleRepository.joinCodeStatus>(),
  loadClaimSettings: vi.fn<typeof PeopleRepository.loadClaimSettings>(),
  setClaimSwitches: vi.fn<typeof PeopleRepository.setClaimSwitches>(),
  setClaimLimits: vi.fn<typeof PeopleRepository.setClaimLimits>(),
}))
vi.mock('~~/server/utils/people-repository', () => repository)

const CLAIM = '4f9f1d0e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const PERSON = '00000000-0000-4000-8000-00000000000a'
const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'

let body: unknown = null
let query: Record<string, unknown> = {}
let headers: Record<string, string> = {}
const setResponseStatus = vi.fn()
let responseHeaders: Record<string, string> = {}
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseStatus', setResponseStatus)
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  responseHeaders[name.toLowerCase()] = value
})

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

beforeEach(() => {
  for (const mock of Object.values(repository)) mock.mockReset()
  setResponseStatus.mockReset()
  body = null
  query = {}
  headers = { 'content-type': 'application/json' }
  responseHeaders = {}
})

describe('who is let through each door', () => {
  // The matrix at the handlers: the permission each asks for, and the roles that hold it. Anything else is 403
  // before the repository is touched. A claim's decider and a person's retirer are the same two roles; the rest
  // of the office has none of these.
  const RESIDENT_AND_OFFICE = [UserRole.ADMIN, UserRole.RESIDENT]
  const OFFICE = [UserRole.ADMIN]
  const DOORS: Array<
    [string, (event: H3Event) => unknown, string | undefined, UserRole[], () => void]
  > = [
    [
      'GET claims',
      claims,
      undefined,
      RESIDENT_AND_OFFICE,
      () => repository.listPendingClaims.mockResolvedValue({ items: [], hasMore: false, total: 0 }),
    ],
    ['POST approve', approve, CLAIM, RESIDENT_AND_OFFICE, () => (body = { role: 'almacenista' })],
    ['POST reject', reject, CLAIM, RESIDENT_AND_OFFICE, () => (body = { reason: 'no_es_de_aqui' })],
    ['GET people', people, undefined, RESIDENT_AND_OFFICE, () => repository.listPeople.mockResolvedValue({ items: [], hasMore: false })],
    ['POST retire', retire, PERSON, RESIDENT_AND_OFFICE, () => undefined],
    ['POST reinstate', reinstate, PERSON, OFFICE, () => undefined],
    [
      'GET join-code',
      getJoinCode,
      undefined,
      RESIDENT_AND_OFFICE,
      () => repository.joinCodeStatus.mockResolvedValue(null),
    ],
    [
      'POST join-code',
      rotateJoinCode,
      undefined,
      RESIDENT_AND_OFFICE,
      () => repository.rotateJoinCode.mockResolvedValue('K7M2QX'),
    ],
    ['GET settings', getSettings, undefined, OFFICE, () => undefined],
    [
      'PUT settings',
      putSettings,
      undefined,
      OFFICE,
      () => (body = { claimsOpen: true, claimRequiresCode: true }),
    ],
    ['PUT limits', limits, undefined, OFFICE, () => (body = LIMITS)],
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

const LIMITS = {
  approverWindow: 25,
  maxPendingPerProject: 100,
  maxClaimsPerProjectDay: 40,
  maxClaimsPerAccountDay: 5,
  maxClaimsPerDigestAccountDay: 3,
  pendingDays: 14,
  retentionDays: 30,
}

describe('GET /api/people/claims', () => {
  it('reads the first page when none is named, and the page asked for', async () => {
    repository.listPendingClaims.mockResolvedValue({ items: [], hasMore: false, total: 0 })
    const event = eventFor(UserRole.RESIDENT)

    await expect(claims(event)).resolves.toEqual({ items: [], hasMore: false, total: 0 })
    expect(repository.listPendingClaims).toHaveBeenLastCalledWith(event, 1)
    query = { page: '3' }
    await claims(event)
    expect(repository.listPendingClaims).toHaveBeenLastCalledWith(event, 3)
  })

  it.each(['0', '-1', '1.5', 'dos'])('refuses the page %s', async (page) => {
    query = { page }

    expect(await statusOf(() => claims(eventFor(UserRole.ADMIN)))).toBe(400)
    expect(repository.listPendingClaims).not.toHaveBeenCalled()
  })
})

describe('GET /api/people', () => {
  it('lists the people the caller may retire, a page at a time, asking for retiring', async () => {
    repository.listPeople.mockResolvedValue({ items: [], hasMore: false })
    const event = eventFor(UserRole.RESIDENT)

    await expect(people(event)).resolves.toEqual({ items: [], hasMore: false })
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

describe('POST /api/people/claims/[id]/approve', () => {
  it('approves with the role given and answers with nothing', async () => {
    body = { role: 'sst' }
    const event = eventFor(UserRole.ADMIN, CLAIM)

    await expect(approve(event)).resolves.toBeNull()
    expect(repository.approveClaim).toHaveBeenCalledExactlyOnceWith(
      event,
      CLAIM,
      ClaimableRole.SAFETY_OFFICER,
    )
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('approve refuses a role outside claimable_role with a 400, before the database', async () => {
    for (const role of [
      'admin',
      'coordinador',
      'calidad',
      'lider_regional',
      'tecnico_oym',
      '',
      null,
      7,
    ]) {
      body = { role }

      expect(await statusOf(() => approve(eventFor(UserRole.ADMIN, CLAIM)))).toBe(400)
    }
    body = {}
    expect(await statusOf(() => approve(eventFor(UserRole.ADMIN, CLAIM)))).toBe(400)
    expect(repository.approveClaim).not.toHaveBeenCalled()
  })

  it('refuses a claim that is not an id, and a body that is not JSON', async () => {
    body = { role: 'sst' }
    expect(await statusOf(() => approve(eventFor(UserRole.ADMIN, 'no-es-un-id')))).toBe(400)
    headers = {}
    expect(await statusOf(() => approve(eventFor(UserRole.ADMIN, CLAIM)))).toBe(400)
    expect(repository.approveClaim).not.toHaveBeenCalled()
  })

  it('approve answers 403 to a role-less session before anything else', async () => {
    body = { role: 'almacenista' }

    expect(await statusOf(() => approve(eventFor('', CLAIM)))).toBe(403)
    expect(repository.approveClaim).not.toHaveBeenCalled()
  })
})

describe('POST /api/people/claims/[id]/reject', () => {
  it('rejects with the reason, which is one of the list, for the database to keep', async () => {
    body = { reason: 'no_lo_conozco' }
    const event = eventFor(UserRole.RESIDENT, CLAIM)

    await expect(reject(event)).resolves.toBeNull()
    expect(repository.rejectClaim).toHaveBeenCalledExactlyOnceWith(event, CLAIM, 'no_lo_conozco')
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('refuses a reason that is not on the list, or none', async () => {
    for (const sent of [{ reason: 'porque sí' }, { reason: '' }, {}, null]) {
      body = sent

      expect(await statusOf(() => reject(eventFor(UserRole.ADMIN, CLAIM)))).toBe(400)
    }
    expect(repository.rejectClaim).not.toHaveBeenCalled()
  })
})

describe('retiring and reinstating', () => {
  it('retires the person named and reinstates her, answering with nothing', async () => {
    const retiring = eventFor(UserRole.RESIDENT, PERSON)
    await expect(retire(retiring)).resolves.toBeNull()
    expect(repository.retirePerson).toHaveBeenCalledExactlyOnceWith(retiring, PERSON)

    const reinstating = eventFor(UserRole.ADMIN, PERSON)
    await expect(reinstate(reinstating)).resolves.toBeNull()
    expect(repository.reinstatePerson).toHaveBeenCalledExactlyOnceWith(reinstating, PERSON)
    expect(setResponseStatus).toHaveBeenCalledTimes(2)
  })

  it("refuses what is not a person's id", async () => {
    expect(await statusOf(() => retire(eventFor(UserRole.ADMIN, '1; drop table people')))).toBe(400)
    expect(await statusOf(() => reinstate(eventFor(UserRole.ADMIN, 'x')))).toBe(400)
    expect(repository.retirePerson).not.toHaveBeenCalled()
    expect(repository.reinstatePerson).not.toHaveBeenCalled()
  })

  it('a resident never reinstates', async () => {
    expect(await statusOf(() => reinstate(eventFor(UserRole.RESIDENT, PERSON)))).toBe(403)
    expect(repository.reinstatePerson).not.toHaveBeenCalled()
  })
})

describe('the join code', () => {
  it('says when the project got its code', async () => {
    repository.joinCodeStatus.mockResolvedValue('2026-12-03T10:00:00.000Z')

    await expect(getJoinCode(eventFor(UserRole.RESIDENT))).resolves.toEqual({
      rotatedAt: '2026-12-03T10:00:00.000Z',
    })
  })

  it("rotates the caller's own project with no body, and answers the code once, to be kept by no cache", async () => {
    repository.rotateJoinCode.mockResolvedValue('K7M2QX')
    body = undefined
    const event = eventFor(UserRole.RESIDENT)

    await expect(rotateJoinCode(event)).resolves.toEqual({ code: 'K7M2QX' })
    expect(repository.rotateJoinCode).toHaveBeenCalledExactlyOnceWith(event, undefined)
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('rotates the project the office names, and refuses what is not a project id', async () => {
    repository.rotateJoinCode.mockResolvedValue('K7M2QX')
    body = { projectId: PROJECT }
    const event = eventFor(UserRole.ADMIN)

    await rotateJoinCode(event)
    expect(repository.rotateJoinCode).toHaveBeenCalledExactlyOnceWith(event, PROJECT)

    body = { projectId: 'la de magangué' }
    expect(await statusOf(() => rotateJoinCode(eventFor(UserRole.ADMIN)))).toBe(400)
  })

  it('never lets the code reach a log: the handler logs nothing and keeps nothing', async () => {
    repository.rotateJoinCode.mockResolvedValue('K7M2QX')
    const spy = vi.spyOn(console, 'error')

    await rotateJoinCode(eventFor(UserRole.ADMIN))

    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('the settings and the limits', () => {
  it('reads them for the office', async () => {
    const settings = {
      claimsOpen: false,
      claimRequiresCode: true,
      limits: LIMITS,
      ranges: Object.fromEntries(Object.keys(LIMITS).map((name) => [name, { min: 1, max: 9 }])) as never,
      updatedBy: 'Darío Admin',
      updatedAt: '2026-12-04T09:00:00.000Z',
    }
    repository.loadClaimSettings.mockResolvedValue(settings)

    await expect(getSettings(eventFor(UserRole.ADMIN))).resolves.toEqual(settings)
  })

  it('sets the switches, and refuses anything but two booleans', async () => {
    body = { claimsOpen: true, claimRequiresCode: false }
    const event = eventFor(UserRole.ADMIN)

    await expect(putSettings(event)).resolves.toBeNull()
    expect(repository.setClaimSwitches).toHaveBeenCalledExactlyOnceWith(event, {
      claimsOpen: true,
      claimRequiresCode: false,
    })

    for (const sent of [
      { claimsOpen: 'yes', claimRequiresCode: true },
      { claimsOpen: true },
      {},
      null,
    ]) {
      body = sent
      expect(await statusOf(() => putSettings(eventFor(UserRole.ADMIN)))).toBe(400)
    }
    expect(repository.setClaimSwitches).toHaveBeenCalledOnce()
  })

  it('sets the limits, and refuses what is not a whole number or is missing', async () => {
    body = LIMITS
    const event = eventFor(UserRole.ADMIN)

    await expect(limits(event)).resolves.toBeNull()
    expect(repository.setClaimLimits).toHaveBeenCalledExactlyOnceWith(event, LIMITS)

    for (const sent of [
      { ...LIMITS, pendingDays: 1.5 },
      { ...LIMITS, pendingDays: '14' },
      { ...LIMITS, approverWindow: undefined },
      null,
    ]) {
      body = sent
      expect(await statusOf(() => limits(eventFor(UserRole.ADMIN)))).toBe(400)
    }
    expect(repository.setClaimLimits).toHaveBeenCalledOnce()
  })
})
