import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OvertimeSchema } from '~/features/reports/schemas'
import { MediaKind, ReportMoment } from '~/features/reports/types'
import {
  findPublishableReport,
  lenientList,
  listAssignedProjects,
  loadDayBoard,
  loadFieldStatus,
  loadProjectDay,
  rowsOfLastRead,
} from '~~/server/utils/reports-repository'

// The database is a stand-in that answers each call with the rows given; what
// is read back is the real parsing and mapping.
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

const VALID = { company: 'Solé', who: 'oficiales', people: 4, hours: 2, reason: null }

describe('lenientList', () => {
  const schema = lenientList(OvertimeSchema)

  it('keeps the items that fit and drops the ones that do not', () => {
    expect(schema.parse([VALID, { company: '', people: 'x' }, null])).toEqual([VALID])
  })

  it('reads anything that is not a list as empty, instead of failing the day', () => {
    expect(schema.parse({ company: 'Solé' })).toEqual([])
    expect(schema.parse(null)).toEqual([])
  })
})

describe('rowsOfLastRead', () => {
  const row = (id: number, at: string) => ({
    solarverso_id: id,
    solarverso_snapshot: {},
    solarverso_synced_at: at,
  })

  it('keeps only the projects the newest read reached', () => {
    const rows = [
      row(1, '2026-11-30T09:00:00+00:00'),
      row(2, '2026-11-30T09:00:00+00:00'),
      row(3, '2026-11-29T09:00:00+00:00'),
    ]
    expect(rowsOfLastRead(rows).map((r) => r.solarverso_id)).toEqual([1, 2])
  })

  it('is empty when nothing was ever read', () => {
    expect(rowsOfLastRead([])).toEqual([])
  })
})

describe('reading terrains', () => {
  it("a project's day carries every project of its terrain, with its thread and message", async () => {
    supabaseRequest.mockResolvedValue({
      code: '0055',
      name: 'Magangué Occidente 2',
      message_id: '1500000000000000002',
      site: [
        {
          project_id: 'p54',
          code: '0054',
          name: 'Magangué Occidente',
          discord_thread_id: '13',
          message_id: '15',
        },
        {
          project_id: 'p55',
          code: '0055',
          name: 'Magangué Occidente 2',
          discord_thread_id: null,
          message_id: null,
        },
      ],
      reports: [],
    })

    await expect(loadProjectDay(event, 'p55', '2026-11-30')).resolves.toEqual({
      day: {
        projectCode: '0055',
        projectName: 'Magangué Occidente 2',
        siteCodes: ['0054', '0055'],
        reportDate: '2026-11-30',
        reports: [],
      },
      site: [
        {
          projectId: 'p54',
          code: '0054',
          name: 'Magangué Occidente',
          threadId: '13',
          messageId: '15',
        },
        {
          projectId: 'p55',
          code: '0055',
          name: 'Magangué Occidente 2',
          threadId: null,
          messageId: null,
        },
      ],
    })
  })

  it('a stored file says which threads of the terrain already have it', async () => {
    supabaseRequest.mockResolvedValue([
      {
        id: 'r1',
        project_id: 'p54',
        author_id: 'ana',
        author_name: 'Ana Residente',
        moment: ReportMoment.MORNING,
        report_date: '2026-11-30',
        captured_at: '2026-11-30T11:52:00+00:00',
        crew: [],
        discord_message_id: null,
        resident_text: null,
        extracted_at: null,
        review_count: 0,
        extraction_failed: false,
        project: { code: '0054', name: 'Magangué Occidente' },
        activities: [],
        media: [
          {
            id: 'f1',
            kind: MediaKind.PHOTO,
            storage_path: 'p54/r1/f1.jpg',
            mime: 'image/jpeg',
            discord_message_id: null,
            transcript: null,
            posts: [{ project_id: 'p55', discord_message_id: '1500000000000000009' }],
          },
        ],
      },
    ])

    const report = await findPublishableReport(event, 'r1')
    expect(report?.media[0]?.posts).toEqual([
      { projectId: 'p55', messageId: '1500000000000000009' },
    ])
  })

  it('a project names its terrain: every code, and those with a thread', async () => {
    supabaseRequest.mockResolvedValue([
      {
        id: 'p54',
        code: '0054',
        name: 'Magangué Occidente',
        region: null,
        site_latitude: null,
        site_longitude: null,
        site_codes: ['0054', '0055', '0056'],
        site_thread_codes: ['0054', '0055'],
        blockers: [],
      },
    ])

    const [project] = await listAssignedProjects(event, 'ana')
    expect(project).toMatchObject({
      siteCodes: ['0054', '0055', '0056'],
      siteThreadCodes: ['0054', '0055'],
    })
  })

  it("the board's rows and the schedule's field state carry the terrain", async () => {
    supabaseRequest.mockResolvedValueOnce([
      {
        project_id: 'p54',
        code: '0054',
        name: 'Magangué Occidente',
        region: null,
        assignees: [],
        moment: null,
        reports: 0,
        last_at: null,
        last_by: null,
        last_site_status: null,
        open_blockers: [],
        site_group: 'g1',
        site_codes: ['0054', '0055'],
      },
    ])
    const [row] = await loadDayBoard(event, '2026-11-30')
    expect(row?.siteCodes).toEqual(['0054', '0055'])

    supabaseRequest.mockResolvedValueOnce([
      {
        id: 'p54',
        code: '0054',
        name: 'Magangué Occidente',
        solarverso_id: 197,
        site_codes: ['0054', '0055'],
        keeps_site_work: true,
        project_assignments: [],
        blockers: [],
        reports: [],
      },
    ])
    const [field] = await loadFieldStatus(event, '2026-11-30')
    expect(field).toMatchObject({ siteCodes: ['0054', '0055'], keepsSiteWork: true })
  })
})
