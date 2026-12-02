import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listChoosableProjects, listManagedProjects } from '~~/server/utils/assignments-repository'

// The database is a stand-in that answers with the rows given; what is read
// back is the real parsing and mapping.
const { supabaseRequest } = vi.hoisted(() => ({
  supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>(),
}))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  supabaseRequest,
}))

const event = { context: {} } as H3Event

beforeEach(() => {
  supabaseRequest.mockReset()
})

describe('listManagedProjects', () => {
  it('reads each project with its terrain, its threads and whether it is in works', async () => {
    supabaseRequest.mockResolvedValue([
      {
        id: 'p56',
        code: '0056',
        name: 'Magangué Occidente 3',
        region: null,
        site_codes: ['0054', '0055', '0056'],
        site_thread_codes: ['0054', '0055'],
        under_construction: false,
        in_operation: true,
        keeps_site_work: false,
        project_assignments: [{ user_name: 'Ana Residente' }],
      },
    ])

    await expect(listManagedProjects(event, 1)).resolves.toEqual({
      hasMore: false,
      items: [
        {
          id: 'p56',
          code: '0056',
          name: 'Magangué Occidente 3',
          region: null,
          siteCodes: ['0054', '0055', '0056'],
          siteThreadCodes: ['0054', '0055'],
          assignees: ['Ana Residente'],
          underConstruction: false,
          inOperation: true,
          keepsSiteWork: false,
        },
      ],
    })
  })

  it('puts the works before the farms that already operate, a project kept in works among the works', async () => {
    supabaseRequest.mockResolvedValue([])

    await listManagedProjects(event, 1)

    const [, , , options] = supabaseRequest.mock.calls[0]!
    expect(options?.query).toMatchObject({ order: 'under_construction.desc,in_operation,region.nullsfirst,code' })
  })
})

describe('listChoosableProjects', () => {
  it('reads one entry per terrain, with every code of it', async () => {
    supabaseRequest.mockResolvedValue([
      { id: 'p54', code: '0054', name: 'Magangué Occidente', site_codes: ['0054', '0055'] },
    ])

    await expect(listChoosableProjects(event)).resolves.toEqual([
      { id: 'p54', code: '0054', name: 'Magangué Occidente', siteCodes: ['0054', '0055'] },
    ])
  })
})
