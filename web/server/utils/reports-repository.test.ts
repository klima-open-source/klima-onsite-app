import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OvertimeSchema } from '~/features/reports/schemas'
import { logger } from '~/core/logger'
import {
  BlockerStatus,
  MediaKind,
  ReportMoment,
  ReportType,
  SafetyObservationKind,
  SiteStatus,
  VarianceReason,
} from '~/features/reports/types'
import { compareSchedule } from '~/features/schedule/compare'
import { MilestoneStatus, ScheduleAlertKind } from '~/features/schedule/types'
import {
  findOpenBlockerReasons,
  findOpenBlockers,
  findPublishableReport,
  lenientList,
  listAssignedProjects,
  listMyAccountIds,
  listMyBlockers,
  listMyMonthAssignments,
  listMyMonthReports,
  listOperatingFarmCodes,
  listOperatingFarmIds,
  loadDayBoard,
  loadFieldStatus,
  loadProjectDay,
  listSolarversoReportTargets,
  loadProjectSchedule,
  loadSolarversoSnapshots,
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
  vi.spyOn(logger, 'error').mockClear().mockImplementation(() => '')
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

    const [project] = await listAssignedProjects(event, 'ana', [VarianceReason.MATERIALS])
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
        assigned_residents: 0,
        blockers: [],
        reports: [],
      },
    ])
    const [field] = await loadFieldStatus(event, '2026-11-30')
    expect(field).toMatchObject({ siteCodes: ['0054', '0055'], keepsSiteWork: true })
  })
})

describe('farms that operate', () => {
  it('asks for the projects in operation that are not under construction, by id and by code', async () => {
    supabaseRequest.mockResolvedValue([{ id: 'p71', code: '0071' }])

    expect(await listOperatingFarmIds(event)).toEqual(new Set(['p71']))
    expect(await listOperatingFarmCodes(event)).toEqual(new Set(['0071']))
    const [, , , options] = supabaseRequest.mock.calls[0]!
    expect(options?.query).toMatchObject({
      in_operation: 'eq.true',
      under_construction: 'eq.false',
    })
  })

  it('says so when a read reaches its cap, and not before', async () => {
    supabaseRequest.mockResolvedValue(
      Array.from({ length: 499 }, (_, i) => ({ id: `p${i}`, code: `${i}` })),
    )
    await listOperatingFarmIds(event)
    expect(logger.error).not.toHaveBeenCalled()

    supabaseRequest.mockResolvedValue(
      Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, code: `${i}` })),
    )
    await listOperatingFarmIds(event)
    expect(logger.error).toHaveBeenCalledWith('capacity', expect.any(Error))
  })

  it('reads the works before the farms, so a cap never cuts the works', async () => {
    supabaseRequest.mockResolvedValue([])
    await loadFieldStatus(event, '2026-11-30')
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({ order: 'under_construction.desc,in_operation,code' })

    supabaseRequest.mockClear()
    supabaseRequest.mockResolvedValue([])
    await loadSolarversoSnapshots(event)
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({
      order: 'solarverso_synced_at.desc,under_construction.desc,in_operation',
    })
  })
})

describe('the schedule after a copy that brought a farm', () => {
  const STAMP = '2026-12-02T09:00:00+00:00'
  const snapshot = (id: number, code: string, state: string) => ({
    id,
    name: `Obra ${code}`,
    code,
    discordThreadId: null,
    site: null,
    state,
    phase: null,
    progress: null,
    fpoSchedule: null,
    fpoContract: null,
    contractDelayDays: null,
    nextMilestone: null,
    supplies: [],
    pendingProcedures: [],
  })

  it('a farm stamped later than the read leaves the works out of it: why the migration copies the read\'s stamp', async () => {
    supabaseRequest.mockResolvedValue([
      { solarverso_id: 2, solarverso_snapshot: snapshot(2, '0071', 'Operación y Mantenimiento'), solarverso_synced_at: '2026-12-02T09:00:05+00:00' },
      { solarverso_id: 1, solarverso_snapshot: snapshot(1, '0054', 'Construcción'), solarverso_synced_at: STAMP },
    ])

    const { projects } = await loadSolarversoSnapshots(event)
    expect([...projects.keys()]).toEqual([2])
  })

  it('keeps every project linked when the new farm carries the stamp of the read', async () => {
    supabaseRequest.mockResolvedValue([
      { solarverso_id: 1, solarverso_snapshot: snapshot(1, '0054', 'Construcción'), solarverso_synced_at: STAMP },
      { solarverso_id: 2, solarverso_snapshot: snapshot(2, '0071', 'Operación y Mantenimiento'), solarverso_synced_at: STAMP },
      { solarverso_id: 3, solarverso_snapshot: snapshot(3, '0055', 'Construcción'), solarverso_synced_at: STAMP },
    ])

    const { projects, syncedAt } = await loadSolarversoSnapshots(event)
    expect(syncedAt).toBe(STAMP)
    expect([...projects.keys()]).toEqual([1, 2, 3])

    const field = (code: string, solarversoId: number, residents: number) => ({
      projectId: `p-${code}`,
      code,
      name: `Obra ${code}`,
      solarversoId,
      residents,
      lastReportDate: '2026-12-01',
      openBlockers: 0,
      siteCodes: [code],
      keepsSiteWork: false,
    })
    const rows = compareSchedule([field('0054', 1, 1), field('0055', 3, 0)], projects, '2026-12-02')
    // The staffed construction project is linked; the unstaffed one still appears, unlinked.
    expect(rows.find((r) => r.code === '0054')?.alerts.map((a) => a.kind)).not.toContain(ScheduleAlertKind.NOT_LINKED)
    expect(rows.find((r) => r.code === '0055')?.alerts.map((a) => a.kind)).toContain(ScheduleAlertKind.NO_RESIDENT)
  })
})

describe('the SST\'s and the storekeeper\'s reports', () => {
  const reportRow = {
    id: 'r1',
    project_id: 'p54',
    author_id: 'sara',
    author_name: 'Sara Seguridad',
    moment: ReportMoment.MORNING,
    report_date: '2026-11-30',
    captured_at: '2026-11-30T12:10:00+00:00',
    crew: [],
    discord_message_id: null,
    resident_text: null,
    extracted_at: null,
    review_count: 0,
    extraction_failed: false,
    project: { code: '0054', name: 'Magangué Occidente' },
    activities: [],
    media: [],
  }

  it('a saved report says whose it is, as the database stamped it; one from before the type is the site\'s', async () => {
    supabaseRequest.mockResolvedValueOnce([{ ...reportRow, report_type: ReportType.SAFETY }])
    expect((await findPublishableReport(event, 'r1'))?.reportType).toBe(ReportType.SAFETY)

    supabaseRequest.mockResolvedValueOnce([reportRow])
    expect((await findPublishableReport(event, 'r1'))?.reportType).toBe(ReportType.SITE)
  })

  it('the day carries each report\'s type, an SST\'s talk and observations, and who answers for a problem and when', async () => {
    supabaseRequest.mockResolvedValue({
      code: '0054',
      name: 'Magangué Occidente',
      message_id: null,
      site: [],
      reports: [
        {
          report_type: ReportType.SAFETY,
          author_name: 'Sara Seguridad',
          moment: ReportMoment.MORNING,
          captured_at: '2026-11-30T12:10:00+00:00',
          site_status: SiteStatus.ON_SITE,
          site_distance_m: 20,
          resident_text: null,
          notes: 'Seguridad: sin incidentes.',
          crew: [],
          absences: [],
          overtime: [],
          achievements: [],
          safety_topic: 'Trabajo en alturas',
          talk_attendees: 22,
          safety_observations: [
            { kind: SafetyObservationKind.MISSING_PPE, description: 'dos sin guantes', area: null },
            { kind: 'otra_cosa', description: 'x', area: null },
          ],
          activities: [],
          problems: [
            { description: 'señalizar la zanja', category: VarianceReason.SAFETY_WORK, owner: 'Construyendo', due_date: '2026-12-01' },
          ],
          transcripts: [],
          voice_notes: 1,
        },
      ],
    })

    const [report] = (await loadProjectDay(event, 'p54', '2026-11-30')).day.reports
    expect(report).toMatchObject({
      type: ReportType.SAFETY,
      safetyTopic: 'Trabajo en alturas',
      talkAttendees: 22,
      safetyObservations: [{ kind: SafetyObservationKind.MISSING_PPE, description: 'dos sin guantes', area: null }],
      problems: [
        { description: 'señalizar la zanja', category: VarianceReason.SAFETY_WORK, owner: 'Construyendo', dueDate: '2026-12-01' },
      ],
    })
  })

  it('a review is shown only the open blockers its type may close, and a store review none at all', async () => {
    supabaseRequest.mockResolvedValue([])
    await findOpenBlockers(event, 'p54', 'r1', [VarianceReason.SAFETY_WORK])
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({ category: 'in.(seguridad_trabajo)' })

    supabaseRequest.mockClear()
    expect(await findOpenBlockers(event, 'p54', 'r1', [])).toEqual([])
    expect(supabaseRequest).not.toHaveBeenCalled()
  })

  it('the schedule counts the site\'s reports, the blockers that stop the work and only residents as assigned', async () => {
    supabaseRequest.mockResolvedValue([
      {
        id: 'p54',
        code: '0054',
        name: 'Magangué Occidente',
        solarverso_id: 1,
        site_codes: ['0054'],
        keeps_site_work: false,
        // Only a storekeeper and an SST assigned: no resident.
        assigned_residents: 0,
        blockers: [
          { id: 'b1', category: VarianceReason.MATERIALS },
          { id: 'b2', category: VarianceReason.SAFETY_WORK },
        ],
        reports: [],
      },
    ])
    const [field] = await loadFieldStatus(event, '2026-11-30')

    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({ 'reports.report_type': `eq.${ReportType.SITE}` })
    expect(String(supabaseRequest.mock.calls[0]![3]?.query?.select)).toContain('assigned_residents')
    expect(field).toMatchObject({ residents: 0, openBlockers: 1 })
    // «Sin residente asignado» still fires for a works project with only an SST or a storekeeper.
    const solarverso = new Map([
      [
        1,
        {
          id: 1,
          name: 'Magangué Occidente',
          code: '0054',
          discordThreadId: null,
          site: null,
          state: 'Construcción',
          phase: null,
          progress: null,
          fpoSchedule: null,
          fpoContract: null,
          contractDelayDays: null,
          nextMilestone: null,
          supplies: [],
          pendingProcedures: [],
        },
      ],
    ])
    expect(compareSchedule([field!], solarverso, '2026-11-30')[0]?.alerts.map((alert) => alert.kind)).toContain(
      ScheduleAlertKind.NO_RESIDENT,
    )
  })

  it('code deployed before the migrations reads the schedule as before them, and says so', async () => {
    // The first query names what the database does not have yet: the transport hands back null for it.
    supabaseRequest.mockResolvedValueOnce(null).mockResolvedValueOnce([
      {
        id: 'p54',
        code: '0054',
        name: 'Magangué Occidente',
        solarverso_id: 1,
        site_codes: ['0054'],
        keeps_site_work: false,
        project_assignments: [{ user_id: 'ana' }, { user_id: 'beto' }],
        blockers: [{ id: 'b1', category: VarianceReason.MATERIALS }],
        reports: [{ report_date: '2026-11-29' }],
      },
    ])

    const [field] = await loadFieldStatus(event, '2026-11-30')

    expect(supabaseRequest.mock.calls[0]![3]?.tolerate).toBeDefined()
    const legacy = supabaseRequest.mock.calls[1]![3]?.query ?? {}
    expect(legacy).not.toHaveProperty('reports.report_type')
    expect(String(legacy.select)).not.toContain('assigned_residents')
    expect(field).toMatchObject({ residents: 2, openBlockers: 1, lastReportDate: '2026-11-29' })
    expect(logger.error).toHaveBeenCalledWith('cronograma', expect.any(Error))
  })
})

describe('the blockers a report may touch', () => {
  it('a project lists only the open blockers of the reasons given, and none at all when none may be closed', async () => {
    supabaseRequest.mockResolvedValue([])
    await listAssignedProjects(event, 'ana', [VarianceReason.SAFETY_WORK])
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({
      'blockers.category': 'in.(seguridad_trabajo)',
      'blockers.status': 'eq.abierto',
    })

    supabaseRequest.mockClear()
    supabaseRequest.mockResolvedValue([
      {
        id: 'p54',
        code: '0054',
        name: 'Magangué Occidente',
        region: null,
        site_latitude: null,
        site_longitude: null,
        site_codes: ['0054'],
        site_thread_codes: ['0054'],
      },
    ])
    const [project] = await listAssignedProjects(event, 'luis', [])
    const query = supabaseRequest.mock.calls[0]![3]?.query ?? {}
    expect(String(query.select)).not.toContain('blockers')
    expect(query).not.toHaveProperty('blockers.category')
    expect(project?.openBlockers).toEqual([])
  })

  it('reads the reasons of the open blockers a report says it closes, in its project', async () => {
    supabaseRequest.mockResolvedValue([{ id: 'b1', category: VarianceReason.MATERIALS }])
    expect(await findOpenBlockerReasons(event, 'p54', ['b1', 'b2'])).toEqual([
      { id: 'b1', category: VarianceReason.MATERIALS },
    ])
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({
      project_id: 'eq.p54',
      status: 'eq.abierto',
      id: 'in.(b1,b2)',
    })
  })
})

describe('«Lo que pediste»: the blockers a person opened', () => {
  const row = (n: number, closer: { author_name: string } | null) => ({
    id: `b${n}`,
    description: `Bloqueo ${n}`,
    category: VarianceReason.MATERIALS,
    status: closer ? BlockerStatus.CLOSED : BlockerStatus.OPEN,
    created_at: `2026-12-0${(n % 9) + 1}T12:00:00+00:00`,
    closed_at: closer ? '2026-12-09T22:00:00+00:00' : null,
    closer,
  })

  it('asks only for hers, the newest first, with who closed each one, one row more than a page', async () => {
    supabaseRequest.mockResolvedValue([])
    await listMyBlockers(event, ['ana', 'ana-old'], 2)
    expect(supabaseRequest.mock.calls[0]![2]).toBe('/blockers')
    expect(supabaseRequest.mock.calls[0]![3]?.query).toEqual({
      select:
        'id,description,category,status,created_at,closed_at,closer:reports!blockers_closed_report_id_fkey(author_name)',
      opened_by: 'in.(ana,ana-old)',
      order: 'created_at.desc,id.desc',
      limit: 31,
      offset: 30,
    })
  })

  it('a closed one says who closed it; an open one, or a closing report she cannot read, names nobody', async () => {
    supabaseRequest.mockResolvedValue([row(1, { author_name: 'Ana Residente' }), row(2, null)])
    expect(await listMyBlockers(event, ['ana'], 1)).toEqual({
      items: [
        {
          id: 'b1',
          description: 'Bloqueo 1',
          category: VarianceReason.MATERIALS,
          status: BlockerStatus.CLOSED,
          openedAt: '2026-12-02T12:00:00+00:00',
          closedAt: '2026-12-09T22:00:00+00:00',
          closedByName: 'Ana Residente',
        },
        {
          id: 'b2',
          description: 'Bloqueo 2',
          category: VarianceReason.MATERIALS,
          status: BlockerStatus.OPEN,
          openedAt: '2026-12-03T12:00:00+00:00',
          closedAt: null,
          closedByName: null,
        },
      ],
      hasMore: false,
    })
  })

  it('a reason this server does not know yet never fails the page: it reads as «otro», and is logged', async () => {
    supabaseRequest.mockResolvedValue([{ ...row(1, null), category: 'categoria_nueva' }, row(2, null)])
    const page = await listMyBlockers(event, ['ana'], 1)
    expect(page.items.map((item) => [item.id, item.category])).toEqual([
      ['b1', VarianceReason.OTHER],
      ['b2', VarianceReason.MATERIALS],
    ])
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('a page never carries the row that only says more follow', async () => {
    supabaseRequest.mockResolvedValue(Array.from({ length: 31 }, (_, n) => row(n, null)))
    const page = await listMyBlockers(event, ['ana'], 1)
    expect(page.items).toHaveLength(30)
    expect(page.hasMore).toBe(true)
  })
})

describe('the board\'s pending items of safety', () => {
  const boardRow = {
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
    site_codes: ['0054'],
  }

  it('each row says the terrain\'s open ones; a database without them yet says none', async () => {
    supabaseRequest.mockResolvedValueOnce([{ ...boardRow, safety_pendings: ['señalizar la zanja'] }])
    expect((await loadDayBoard(event, '2026-11-30'))[0]?.safetyPendings).toEqual(['señalizar la zanja'])

    supabaseRequest.mockResolvedValueOnce([boardRow])
    expect((await loadDayBoard(event, '2026-11-30'))[0]?.safetyPendings).toEqual([])
  })
})

describe('reportes a tiempo: one person’s month, as she may read it', () => {
  const REAL = { is_test: false }

  const reportRow = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    report_date: '2026-12-01',
    moment: ReportMoment.MORNING,
    report_type: ReportType.SITE,
    extracted_at: '2026-12-01T15:00:00+00:00',
    resident_text: null,
    extraction_failed: false,
    project: REAL,
    ...overrides,
  })

  it('her assignments that touch the month, and which were on a real project', async () => {
    supabaseRequest.mockResolvedValue([
      { assigned_at: '2026-11-20T13:00:00+00:00', ended_at: null, project: REAL },
      {
        assigned_at: '2026-11-01T13:00:00+00:00',
        ended_at: '2026-12-02T17:00:00+00:00',
        project: { is_test: true },
      },
      // A project she left long ago is no longer hers to read.
      {
        assigned_at: '2026-10-01T13:00:00+00:00',
        ended_at: '2026-12-01T17:00:00+00:00',
        project: null,
      },
    ])

    expect(await listMyMonthAssignments(event, ['ana'], '2026-12')).toEqual([
      { from: '2026-11-20T13:00:00+00:00', until: null, realProject: true },
      { from: '2026-11-01T13:00:00+00:00', until: '2026-12-02T17:00:00+00:00', realProject: false },
      { from: '2026-10-01T13:00:00+00:00', until: '2026-12-01T17:00:00+00:00', realProject: false },
    ])
    expect(supabaseRequest.mock.calls[0]![2]).toBe('/project_assignments')
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({
      select: 'assigned_at,ended_at,project:projects(is_test)',
      user_id: 'in.(ana)',
      assigned_at: 'lt.2027-01-01T00:00:00-05:00',
      or: '(ended_at.is.null,ended_at.gte."2026-12-01T00:00:00-05:00")',
    })
  })

  it('her reports of the month, by the day and the moment they were recorded in, never another person’s', async () => {
    supabaseRequest.mockResolvedValueOnce([
      reportRow('r1'),
      reportRow('r2', {
        moment: ReportMoment.MIDDAY,
        extracted_at: null,
        resident_text: 'Se fundieron las bases.',
      }),
      reportRow('r3', { report_type: ReportType.SAFETY, project: { is_test: true } }),
      // Reviewed, and nothing heard: silence or noise.
      reportRow('r4', { moment: ReportMoment.AFTERNOON, extracted_at: null }),
    ])

    expect(await listMyMonthReports(event, ['ana'], '2026-12')).toEqual([
      {
        date: '2026-12-01',
        moment: ReportMoment.MORNING,
        type: ReportType.SITE,
        realProject: true,
        heard: true,
      },
      {
        date: '2026-12-01',
        moment: ReportMoment.MIDDAY,
        type: ReportType.SITE,
        realProject: true,
        heard: true,
      },
      {
        date: '2026-12-01',
        moment: ReportMoment.MORNING,
        type: ReportType.SAFETY,
        realProject: false,
        heard: true,
      },
      {
        date: '2026-12-01',
        moment: ReportMoment.AFTERNOON,
        type: ReportType.SITE,
        realProject: true,
        heard: false,
      },
    ])
    // Nothing hangs on a transcript: no second read.
    expect(supabaseRequest).toHaveBeenCalledTimes(1)
    expect(supabaseRequest.mock.calls[0]![2]).toBe('/reports')
    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({
      select:
        'id,report_date,moment,report_type,extracted_at,resident_text,extraction_failed,project:projects(is_test)',
      author_id: 'in.(ana)',
      and: '(report_date.gte.2026-12-01,report_date.lte.2026-12-31)',
    })
  })

  it('the voice notes are read only for the reports whose review could not be done', async () => {
    supabaseRequest
      .mockResolvedValueOnce([
        reportRow('r1'),
        reportRow('r2', { extracted_at: null, extraction_failed: true }),
        reportRow('r3', { extracted_at: null, extraction_failed: true }),
      ])
      .mockResolvedValueOnce([
        { report_id: 'r2', transcript: 'Hoy se tendió el cable de la fila tres.' },
        { report_id: 'r3', transcript: 'Eh… sí.' },
        { report_id: 'r3', transcript: null },
      ])

    const reports = await listMyMonthReports(event, ['ana'], '2026-12')

    expect(reports.map((report) => report.heard)).toEqual([true, true, false])
    expect(supabaseRequest.mock.calls[1]![2]).toBe('/report_media')
    expect(supabaseRequest.mock.calls[1]![3]?.query).toMatchObject({
      select: 'report_id,transcript',
      kind: `eq.${MediaKind.AUDIO}`,
      report_id: 'in.(r2,r3)',
    })
  })
})

describe('what is hers follows her person: the accounts of the session', () => {
  it('asks the database which accounts are hers (it knows from the session alone) and reads the list', async () => {
    supabaseRequest.mockResolvedValue(['ana-new', 'ana-old'])

    expect(await listMyAccountIds(event)).toEqual(['ana-new', 'ana-old'])
    expect(supabaseRequest.mock.calls[0]![2]).toBe('/rpc/my_accounts')
    expect(supabaseRequest.mock.calls[0]![3]).toMatchObject({ method: 'POST', body: {} })
  })

  it('a retired person has none, and then nothing is read at all', async () => {
    supabaseRequest.mockResolvedValue([])

    expect(await listMyAccountIds(event)).toEqual([])
    expect(await listMyBlockers(event, [], 1)).toEqual({ items: [], hasMore: false })
    expect(await listMyMonthAssignments(event, [], '2026-12')).toEqual([])
    expect(await listMyMonthReports(event, [], '2026-12')).toEqual([])
    expect(supabaseRequest).toHaveBeenCalledTimes(1)
  })

  it('reads the reports, the assignments and the blockers of every account of hers', async () => {
    supabaseRequest.mockResolvedValue([])
    await listMyMonthReports(event, ['a', 'b'], '2026-12')
    await listMyMonthAssignments(event, ['a', 'b'], '2026-12')

    expect(supabaseRequest.mock.calls[0]![3]?.query).toMatchObject({ author_id: 'in.(a,b)' })
    expect(supabaseRequest.mock.calls[1]![3]?.query).toMatchObject({ user_id: 'in.(a,b)' })
  })
})

describe('loadProjectSchedule', () => {
  const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
  const SYNCED = '2026-12-02T09:00:00+00:00'
  const snapshot = (nextMilestone: unknown) => ({
    id: 197,
    name: 'Magangué Occidente',
    code: '0054',
    discordThreadId: null,
    site: null,
    state: 'Construcción',
    phase: null,
    progress: 61.5,
    fpoSchedule: null,
    fpoContract: null,
    contractDelayDays: null,
    nextMilestone,
    supplies: [],
    pendingProcedures: [],
  })
  const row = (
    solarverso_snapshot: unknown,
    solarverso_synced_at: string | null = SYNCED,
    solarverso_report: unknown = null,
    solarverso_report_at: string | null = null,
  ) => [{ id: PROJECT, solarverso_snapshot, solarverso_synced_at, solarverso_report, solarverso_report_at }]

  it('asks for that one obra with the caller\'s rights, and no more than its row', async () => {
    supabaseRequest.mockResolvedValue(row(snapshot(null)))
    await loadProjectSchedule(event, PROJECT)

    expect(supabaseRequest.mock.calls[0]![3]?.query).toEqual({
      select: 'id,solarverso_snapshot,solarverso_synced_at,solarverso_report,solarverso_report_at',
      id: `eq.${PROJECT}`,
      limit: 1,
    })
  })

  it('reads the milestone and the day of the copy from the row', async () => {
    supabaseRequest.mockResolvedValue(
      row(snapshot({ name: 'Hincado', progress: 40, expectedProgress: 60, plannedEnd: null, projectedEnd: null, isDelayed: true })),
    )

    expect(await loadProjectSchedule(event, PROJECT)).toEqual({
      projectId: PROJECT,
      progress: 61.5,
      syncedAt: SYNCED,
      activities: [],
      plannedOperationDate: null,
      supplies: [],
      milestones: [
        {
          name: 'Hincado',
          progress: 40,
          expected: 60,
          delta: -20,
          status: MilestoneStatus.BEHIND,
          plannedEnd: null,
          projectedEnd: null,
          delayed: true,
        },
      ],
    })
  })

  it('reads the report apart from the copy, and a copy made before the projected end was read still fits', async () => {
    const report = {
      plannedOperationDate: '2027-03-04',
      progress: 32.5,
      activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
      supplies: [{ name: 'Paneles', text: 'En zona franca, llegada al proyecto 2026-12-04' }],
    }
    supabaseRequest.mockResolvedValue(
      row(
        snapshot({ name: 'Hincado', progress: 40, expectedProgress: 60, plannedEnd: '2026-12-10', isDelayed: false }),
        SYNCED,
        report,
        '2026-12-01T09:00:00+00:00',
      ),
    )

    const schedule = await loadProjectSchedule(event, PROJECT)
    expect(schedule).toMatchObject({
      activities: report.activities,
      supplies: report.supplies,
      plannedOperationDate: '2027-03-04',
      syncedAt: '2026-12-01T09:00:00+00:00',
    })
    expect(schedule?.milestones[0]).toMatchObject({ plannedEnd: '2026-12-10', projectedEnd: null, delayed: false })
  })

  it('code deployed before its migration answers with the milestone alone, logging it once and never failing', async () => {
    supabaseRequest.mockImplementation(async (_event, _api, _path, request) =>
      request?.query?.select?.toString().includes('solarverso_report') ? null : row(snapshot(null)),
    )
    vi.mocked(logger.error).mockClear()

    const first = await loadProjectSchedule(event, PROJECT)
    await loadProjectSchedule(event, PROJECT)

    expect(first).toMatchObject({ progress: 61.5, activities: [], syncedAt: SYNCED })
    const logged = vi.mocked(logger.error).mock.calls.filter(([scope]) => scope === 'cronograma')
    expect(logged.length).toBeLessThanOrEqual(1)
    expect(supabaseRequest.mock.calls.some(([, , , request]) => request?.tolerate !== undefined)).toBe(true)
  })

  it('a report that no longer fits is logged and left out; the rest still answers', async () => {
    supabaseRequest.mockResolvedValue(row(snapshot(null), SYNCED, { activities: 'x' }, SYNCED))

    const schedule = await loadProjectSchedule(event, PROJECT)
    expect(schedule).toMatchObject({ progress: 61.5, activities: [], syncedAt: SYNCED })
    expect(logger.error).toHaveBeenCalledWith('solarverso', expect.any(Error))
  })

  it('a milestone without an expected value is no_plan, never behind', async () => {
    supabaseRequest.mockResolvedValue(
      row(snapshot({ name: 'Hincado', progress: 0, expectedProgress: null, plannedEnd: null, isDelayed: false })),
    )

    const schedule = await loadProjectSchedule(event, PROJECT)
    expect(schedule?.milestones[0]).toMatchObject({ delta: null, status: MilestoneStatus.NO_PLAN })
  })

  it('is null when the database shows the caller no row: an obra that is not hers', async () => {
    supabaseRequest.mockResolvedValue([])
    expect(await loadProjectSchedule(event, PROJECT)).toBeNull()
  })

  it('an obra Solarverso was never read for answers an empty schedule with no date', async () => {
    supabaseRequest.mockResolvedValue(row(null, null))

    expect(await loadProjectSchedule(event, PROJECT)).toEqual({
      projectId: PROJECT,
      progress: null,
      milestones: [],
      activities: [],
      plannedOperationDate: null,
      supplies: [],
      syncedAt: null,
    })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a copy that no longer fits is logged and answers as empty, not as a failure', async () => {
    supabaseRequest.mockResolvedValue(row({ id: 'x' }))

    expect(await loadProjectSchedule(event, PROJECT)).toMatchObject({ milestones: [], syncedAt: null })
    expect(logger.error).toHaveBeenCalledWith('solarverso', expect.any(Error))
  })
})

describe('listSolarversoReportTargets', () => {
  it('reads the obras in the order the database gives, with the activities each already has', async () => {
    supabaseRequest.mockResolvedValue([
      { solarverso_id: 30, previous_activities: 0 },
      { solarverso_id: 10, previous_activities: 12 },
    ])
    expect(await listSolarversoReportTargets(event, 'robot-token')).toEqual([
      { solarversoId: 30, previousActivities: 0 },
      { solarversoId: 10, previousActivities: 12 },
    ])
    expect(supabaseRequest.mock.calls[0]![3]).toMatchObject({ accessToken: 'robot-token' })
  })
})
