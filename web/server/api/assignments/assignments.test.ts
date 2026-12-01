import type { H3Event } from 'h3'
import type * as AssignmentsRepository from '~~/server/utils/assignments-repository'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Region } from '~/features/assignments/types'
import { UserRole } from '~/types/user'
import chooseMine from '../my-project/index.put'
import options from '../my-project/options.get'
import setLeader from './leaders/[id].put'
import assign from './people/[id].put'
import people from './people.get'
import setRegion from './projects/[id].put'
import setSiteWork from './projects/[id]/site-work.put'
import projects from './projects.get'
import setSite from './sites.post'

// Who works where, from the request to the repository. Supabase is a stand-in;
// what each handler asks permission for, what it refuses and what it passes on
// are the real ones. The 403 of someone without the permission is
// `endpoints.guard.test.ts`, and who the database lets through is `access.sql`.

const repository = vi.hoisted(() => ({
  listChoosableProjects: vi.fn<typeof AssignmentsRepository.listChoosableProjects>(),
  chooseMyProject: vi.fn<typeof AssignmentsRepository.chooseMyProject>(),
  listAssignablePeople: vi.fn<typeof AssignmentsRepository.listAssignablePeople>(),
  assignProject: vi.fn<typeof AssignmentsRepository.assignProject>(),
  listManagedProjects: vi.fn<typeof AssignmentsRepository.listManagedProjects>(),
  setProjectRegion: vi.fn<typeof AssignmentsRepository.setProjectRegion>(),
  setLeaderRegions: vi.fn<typeof AssignmentsRepository.setLeaderRegions>(),
  setSiteGroup: vi.fn<typeof AssignmentsRepository.setSiteGroup>(),
  setKeepsSiteWork: vi.fn<typeof AssignmentsRepository.setKeepsSiteWork>(),
}))
vi.mock('~~/server/utils/assignments-repository', () => repository)

const ANA = '00000000-0000-4000-8000-00000000000a'
const MAGANGUE = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const MAGANGUE_2 = '3c4d5e6f-7081-4923-8b4c-5d6e7f809102'
const OPTION = {
  id: MAGANGUE,
  code: '0054',
  name: 'Magangué Occidente',
  siteCodes: ['0054', '0055'],
}

let body: unknown = null
let query: Record<string, unknown> = {}
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getQuery', () => query)
const setResponseStatus = vi.fn()
vi.stubGlobal('setResponseStatus', setResponseStatus)

function eventFor(id?: string) {
  return {
    context: {
      requirePermission: vi.fn(),
      user: { id: 'caller-id', role: UserRole.ADMIN },
      accessToken: 'token',
      params: id === undefined ? {} : { id },
    },
  } as unknown as H3Event & { context: { requirePermission: ReturnType<typeof vi.fn> } }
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
})

describe('GET /api/my-project/options', () => {
  it('lists what the database offers this person', async () => {
    const event = eventFor()
    repository.listChoosableProjects.mockResolvedValue([OPTION])

    await expect(options(event)).resolves.toEqual([OPTION])
    expect(event.context.requirePermission).toHaveBeenCalledWith('reports:create')
    expect(repository.listChoosableProjects).toHaveBeenCalledExactlyOnceWith(event)
  })
})

describe('PUT /api/my-project', () => {
  it('chooses the project and answers with nothing', async () => {
    const event = eventFor()
    body = { projectId: MAGANGUE }

    await expect(chooseMine(event)).resolves.toBeNull()
    expect(event.context.requirePermission).toHaveBeenCalledWith('reports:create')
    expect(repository.chooseMyProject).toHaveBeenCalledExactlyOnceWith(event, MAGANGUE)
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it.each([{ projectId: 'magangue' }, { projectId: null }, {}, null])(
    'refuses %j before it reaches the database',
    async (sent) => {
      body = sent

      expect(await statusOf(() => chooseMine(eventFor()))).toBe(400)
      expect(repository.chooseMyProject).not.toHaveBeenCalled()
    },
  )
})

describe('GET /api/assignments/people', () => {
  it('reads the first page when none is named', async () => {
    const event = eventFor()
    repository.listAssignablePeople.mockResolvedValue({ items: [], hasMore: false })

    await expect(people(event)).resolves.toEqual({ items: [], hasMore: false })
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.listAssignablePeople).toHaveBeenCalledExactlyOnceWith(event, 1)
  })

  it('reads the page asked for', async () => {
    query = { page: '3' }
    repository.listAssignablePeople.mockResolvedValue({ items: [], hasMore: false })
    const event = eventFor()

    await people(event)
    expect(repository.listAssignablePeople).toHaveBeenCalledExactlyOnceWith(event, 3)
  })

  it.each(['0', '-1', '1.5', 'dos'])('refuses the page %s', async (page) => {
    query = { page }

    expect(await statusOf(() => people(eventFor()))).toBe(400)
    expect(repository.listAssignablePeople).not.toHaveBeenCalled()
  })
})

describe('PUT /api/assignments/people/[id]', () => {
  it('assigns the project to the person of the route', async () => {
    const event = eventFor(ANA)
    body = { projectId: MAGANGUE }

    await expect(assign(event)).resolves.toBeNull()
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.assignProject).toHaveBeenCalledExactlyOnceWith(event, ANA, MAGANGUE)
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('leaves the person without a project when it is null', async () => {
    const event = eventFor(ANA)
    body = { projectId: null }

    await assign(event)
    expect(repository.assignProject).toHaveBeenCalledExactlyOnceWith(event, ANA, null)
  })

  it.each([{ projectId: 'magangue' }, {}, null])('refuses the body %j', async (sent) => {
    body = sent

    expect(await statusOf(() => assign(eventFor(ANA)))).toBe(400)
    expect(repository.assignProject).not.toHaveBeenCalled()
  })

  it('refuses a person id that is not one', async () => {
    body = { projectId: MAGANGUE }

    expect(await statusOf(() => assign(eventFor('ana')))).toBe(400)
    expect(repository.assignProject).not.toHaveBeenCalled()
  })
})

describe('GET /api/assignments/projects', () => {
  it('reads the page asked for', async () => {
    query = { page: '2' }
    const page = {
      items: [
        {
          ...OPTION,
          siteThreadCodes: ['0054', '0055'],
          region: null,
          assignees: ['Ana Residente'],
          underConstruction: true,
          inOperation: false,
          keepsSiteWork: false,
        },
      ],
      hasMore: true,
    }
    repository.listManagedProjects.mockResolvedValue(page)
    const event = eventFor()

    await expect(projects(event)).resolves.toEqual(page)
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.listManagedProjects).toHaveBeenCalledExactlyOnceWith(event, 2)
  })

  it('refuses a page that is not a number', async () => {
    query = { page: 'x' }

    expect(await statusOf(() => projects(eventFor()))).toBe(400)
    expect(repository.listManagedProjects).not.toHaveBeenCalled()
  })
})

describe('PUT /api/assignments/projects/[id]', () => {
  it('sets the region of the project of the route', async () => {
    const event = eventFor(MAGANGUE)
    body = { region: Region.SABANA_COSTA }

    await expect(setRegion(event)).resolves.toBeNull()
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.setProjectRegion).toHaveBeenCalledExactlyOnceWith(
      event,
      MAGANGUE,
      Region.SABANA_COSTA,
    )
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('takes the region away when it is null', async () => {
    const event = eventFor(MAGANGUE)
    body = { region: null }

    await setRegion(event)
    expect(repository.setProjectRegion).toHaveBeenCalledExactlyOnceWith(event, MAGANGUE, null)
  })

  it.each([{ region: 'antioquia' }, { region: '' }, {}, null])(
    'refuses the body %j',
    async (sent) => {
      body = sent

      expect(await statusOf(() => setRegion(eventFor(MAGANGUE)))).toBe(400)
      expect(repository.setProjectRegion).not.toHaveBeenCalled()
    },
  )

  it('refuses a project id that is not one', async () => {
    body = { region: Region.SANTANDER }

    expect(await statusOf(() => setRegion(eventFor('0054')))).toBe(400)
    expect(repository.setProjectRegion).not.toHaveBeenCalled()
  })
})

describe('PUT /api/assignments/leaders/[id]', () => {
  it('replaces the regions of the leader of the route', async () => {
    const event = eventFor(ANA)
    body = { regions: [Region.SANTANDER, Region.CESAR_GUAJIRA] }

    await expect(setLeader(event)).resolves.toBeNull()
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.setLeaderRegions).toHaveBeenCalledExactlyOnceWith(event, ANA, [
      Region.SANTANDER,
      Region.CESAR_GUAJIRA,
    ])
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('accepts an empty list: the leader is left with no region', async () => {
    const event = eventFor(ANA)
    body = { regions: [] }

    await setLeader(event)
    expect(repository.setLeaderRegions).toHaveBeenCalledExactlyOnceWith(event, ANA, [])
  })

  it.each([{ regions: ['antioquia'] }, { regions: Region.SANTANDER }, {}, null])(
    'refuses the body %j',
    async (sent) => {
      body = sent

      expect(await statusOf(() => setLeader(eventFor(ANA)))).toBe(400)
      expect(repository.setLeaderRegions).not.toHaveBeenCalled()
    },
  )
})

describe('POST /api/assignments/sites', () => {
  it('puts the projects on one terrain', async () => {
    const event = eventFor()
    body = { projectIds: [MAGANGUE, MAGANGUE_2] }

    await expect(setSite(event)).resolves.toBeNull()
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.setSiteGroup).toHaveBeenCalledExactlyOnceWith(event, [MAGANGUE, MAGANGUE_2])
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)
  })

  it('separates one project from its terrain', async () => {
    const event = eventFor()
    body = { projectIds: [MAGANGUE_2] }

    await setSite(event)
    expect(repository.setSiteGroup).toHaveBeenCalledExactlyOnceWith(event, [MAGANGUE_2])
  })

  it.each([{ projectIds: [] }, { projectIds: ['0054'] }, { projectIds: MAGANGUE }, {}, null])(
    'refuses the body %j before it reaches the database',
    async (sent) => {
      body = sent

      expect(await statusOf(() => setSite(eventFor()))).toBe(400)
      expect(repository.setSiteGroup).not.toHaveBeenCalled()
    },
  )
})

describe('PUT /api/assignments/projects/[id]/site-work', () => {
  it('keeps the project of the route in works, or lets it go', async () => {
    const event = eventFor(MAGANGUE)
    body = { keepsSiteWork: true }

    await expect(setSiteWork(event)).resolves.toBeNull()
    expect(event.context.requirePermission).toHaveBeenCalledWith('assignments:manage')
    expect(repository.setKeepsSiteWork).toHaveBeenCalledExactlyOnceWith(event, MAGANGUE, true)
    expect(setResponseStatus).toHaveBeenCalledWith(event, 204)

    body = { keepsSiteWork: false }
    await setSiteWork(eventFor(MAGANGUE))
    expect(repository.setKeepsSiteWork).toHaveBeenLastCalledWith(expect.anything(), MAGANGUE, false)
  })

  it.each([{ keepsSiteWork: 'sí' }, { keepsSiteWork: null }, {}, null])(
    'refuses the body %j before it reaches the database',
    async (sent) => {
      body = sent

      expect(await statusOf(() => setSiteWork(eventFor(MAGANGUE)))).toBe(400)
      expect(repository.setKeepsSiteWork).not.toHaveBeenCalled()
    },
  )

  it('refuses a project id that is not one', async () => {
    body = { keepsSiteWork: true }

    expect(await statusOf(() => setSiteWork(eventFor('0054')))).toBe(400)
    expect(repository.setKeepsSiteWork).not.toHaveBeenCalled()
  })
})
