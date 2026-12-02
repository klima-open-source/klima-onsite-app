/**
 * Where assignments are kept: who works on which project, each project's
 * region and the regions each regional leader follows. The only file that
 * knows their tables, columns and functions.
 *
 * Every call carries the caller's own session. The database decides who may
 * assign and who may read what; nothing here filters on its own authority.
 */
import type { H3Event } from 'h3'
import type { ErrorCode } from '~/core/errors'
import type {
  AssignablePerson,
  ManagedProject,
  Page,
  SiteProjectOption,
} from '~/features/assignments/types'
import { FetchError } from 'ofetch'
import { z } from 'zod'
import { Region } from '~/features/assignments/types'
import { UserRole } from '~/types/user'
import { apiError } from '~~/server/utils/api-error'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Table {
  PROJECTS = '/projects',
  REGION_LEADERS = '/region_leaders',
}

enum Rpc {
  CHOOSABLE_PROJECTS = '/rpc/choosable_projects',
  CHOOSE_MY_PROJECT = '/rpc/choose_my_project',
  ASSIGNABLE_PEOPLE = '/rpc/assignable_people',
  ASSIGN_PROJECT = '/rpc/assign_project',
  SET_REGION_LEADER = '/rpc/set_region_leader',
  SET_SITE_GROUP = '/rpc/set_site_group',
  SET_KEEPS_SITE_WORK = '/rpc/set_keeps_site_work',
}

/** PostgREST's statuses for the refusals these functions raise themselves. */
enum Refusal {
  /** `22023`: the person or the project cannot take that change. */
  INVALID = 400,
  /** `42501`: the caller may not do it. */
  FORBIDDEN = 403,
}

/** Every active project, a few hundred at most; a guard, not a page size. */
const MAX_CHOOSABLE_PROJECTS = 500
/** One page of the admin's lists. The database serves 200 at most. */
const ASSIGNMENTS_PAGE_SIZE = 100

/** The database's own words for a resident who may not choose (see `choose_my_project`). */
const ALREADY_ASSIGNED = 'Tu obra ya está asignada. Pide el cambio a un administrador.'
const CANNOT_ASSIGN =
  'No se pudo guardar: esa persona o esa obra ya no admiten el cambio. Vuelve a cargar la página.'
const NOT_ADMIN = 'Solo un administrador cambia las asignaciones.'
const CANNOT_REGROUP =
  'No se pudo guardar: solo se juntan obras activas que no son de prueba. Vuelve a cargar la página.'

/**
 * Calls a function that changes something, putting its refusals in words of
 * their own: the transport's generic ones talk about reports.
 */
async function change(
  event: H3Event,
  rpc: Rpc,
  body: Record<string, unknown>,
  refusals: Partial<Record<Refusal, [ErrorCode, string]>>,
): Promise<void> {
  let refused: [ErrorCode, string] | undefined

  await supabaseRequest(event, SupabaseApi.REST, rpc, {
    method: 'POST',
    body,
    tolerate: (err) => {
      const status = err instanceof FetchError ? err.response?.status : undefined
      refused =
        status === Refusal.INVALID || status === Refusal.FORBIDDEN ? refusals[status] : undefined
      return refused !== undefined
    },
  })

  if (refused) throw apiError(...refused)
}

/** The offset of a 1-based page, and one row more than a page: that row says whether another follows. */
function pageWindow(page: number): { limit: number; offset: number } {
  return { limit: ASSIGNMENTS_PAGE_SIZE + 1, offset: (page - 1) * ASSIGNMENTS_PAGE_SIZE }
}

function toPage<T>(rows: T[]): Page<T> {
  return {
    items: rows.slice(0, ASSIGNMENTS_PAGE_SIZE),
    hasMore: rows.length > ASSIGNMENTS_PAGE_SIZE,
  }
}

// ─── «¿Cuál es tu obra?» ─────────────────────────────────────────────────────

const ProjectOptionRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  site_codes: z.array(z.string()),
})

/**
 * The projects the caller may pick as their own — among those she had before —
 * by code, one per terrain, with the codes of its terrain. Empty for whoever
 * may not choose.
 */
export async function listChoosableProjects(event: H3Event): Promise<SiteProjectOption[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.CHOOSABLE_PROJECTS, {
    method: 'POST',
    query: { limit: MAX_CHOOSABLE_PROJECTS },
    body: {},
  })
  return z
    .array(ProjectOptionRowSchema)
    .parse(rows)
    .map((row) => ({ id: row.id, code: row.code, name: row.name, siteCodes: row.site_codes }))
}

/** The caller's own project, chosen once. Refused, in the database's words, to whoever already has one. */
export async function chooseMyProject(event: H3Event, projectId: string): Promise<void> {
  await change(
    event,
    Rpc.CHOOSE_MY_PROJECT,
    { p_project_id: projectId },
    { [Refusal.FORBIDDEN]: ['FORBIDDEN', ALREADY_ASSIGNED] },
  )
}

// ─── The admin's side ────────────────────────────────────────────────────────

const PersonRowSchema = z.object({
  user_id: z.string(),
  name: z.string(),
  role: z.enum(UserRole),
  project_id: z.string().nullable(),
  project_code: z.string().nullable(),
  project_name: z.string().nullable(),
  assigned_at: z.string().nullable(),
  assigned_by_name: z.string().nullable(),
})

const LeaderRegionRowSchema = z.object({ user_id: z.string(), region: z.enum(Region) })

/** The regions of these leaders, by leader. */
async function regionsOf(event: H3Event, leaderIds: string[]): Promise<Map<string, Region[]>> {
  const regions = new Map<string, Region[]>()
  if (leaderIds.length === 0) return regions

  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.REGION_LEADERS, {
    query: {
      select: 'user_id,region',
      user_id: `in.(${leaderIds.join(',')})`,
      order: 'region',
      limit: leaderIds.length * Object.values(Region).length,
    },
  })
  for (const row of z.array(LeaderRegionRowSchema).parse(rows)) {
    regions.set(row.user_id, [...(regions.get(row.user_id) ?? []), row.region])
  }
  return regions
}

/**
 * Residents and regional leaders with the project each has, whoever has none
 * first. Regional leaders come with the regions they follow.
 */
export async function listAssignablePeople(
  event: H3Event,
  page: number,
): Promise<Page<AssignablePerson>> {
  const { limit, offset } = pageWindow(page)
  const answer = await supabaseRequest(event, SupabaseApi.REST, Rpc.ASSIGNABLE_PEOPLE, {
    method: 'POST',
    body: { p_limit: limit, p_offset: offset },
  })
  const { items: rows, hasMore } = toPage(z.array(PersonRowSchema).parse(answer))
  const regions = await regionsOf(
    event,
    rows.filter(({ role }) => role === UserRole.REGIONAL_LEADER).map((row) => row.user_id),
  )

  return {
    hasMore,
    items: rows.map((row) => ({
      id: row.user_id,
      name: row.name,
      role: row.role,
      project:
        row.project_id !== null && row.project_code !== null && row.project_name !== null
          ? { id: row.project_id, code: row.project_code, name: row.project_name }
          : null,
      assignedAt: row.assigned_at,
      assignedByName: row.assigned_by_name,
      regions: regions.get(row.user_id) ?? [],
    })),
  }
}

/** Gives the person that project, ending the one they had. Null only ends it. */
export async function assignProject(
  event: H3Event,
  userId: string,
  projectId: string | null,
): Promise<void> {
  await change(
    event,
    Rpc.ASSIGN_PROJECT,
    { p_user_id: userId, p_project_id: projectId },
    {
      [Refusal.INVALID]: ['BAD_REQUEST', CANNOT_ASSIGN],
      [Refusal.FORBIDDEN]: ['FORBIDDEN', NOT_ADMIN],
    },
  )
}

const ManagedProjectRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  region: z.enum(Region).nullable(),
  site_codes: z.array(z.string()),
  site_thread_codes: z.array(z.string()),
  under_construction: z.boolean(),
  in_operation: z.boolean(),
  keeps_site_work: z.boolean(),
  project_assignments: z.array(z.object({ user_name: z.string() })),
})

/**
 * The active projects with their terrain, their region, who works there today
 * and whether they are in works; the works first, then the farms that already
 * operate, those without a region first in each.
 */
export async function listManagedProjects(
  event: H3Event,
  page: number,
): Promise<Page<ManagedProject>> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    query: {
      select:
        'id,code,name,region,site_codes,site_thread_codes,under_construction,in_operation,keeps_site_work,project_assignments(user_name)',
      'project_assignments.ended_at': 'is.null',
      'project_assignments.order': 'user_name',
      active: 'eq.true',
      // Works first, farms that already operate after them: a page never cuts the works off.
      order: 'under_construction.desc,in_operation,region.nullsfirst,code',
      ...pageWindow(page),
    },
  })

  return toPage(
    z
      .array(ManagedProjectRowSchema)
      .parse(rows)
      .map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        region: row.region,
        siteCodes: row.site_codes,
        siteThreadCodes: row.site_thread_codes,
        assignees: row.project_assignments.map((assignment) => assignment.user_name),
        underConstruction: row.under_construction,
        inOperation: row.in_operation,
        keepsSiteWork: row.keeps_site_work,
      })),
  )
}

const UpdatedRowSchema = z.object({ id: z.string() })

/**
 * Sets a project's region, or takes it away. A plain update: the projects
 * policy lets only an admin through, and anyone else changes no row — which is
 * answered the same as a project that does not exist.
 */
export async function setProjectRegion(
  event: H3Event,
  projectId: string,
  region: Region | null,
): Promise<void> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Table.PROJECTS, {
    method: 'PATCH',
    query: { id: `eq.${projectId}`, select: 'id' },
    headers: { Prefer: 'return=representation' },
    body: { region },
  })

  if (z.array(UpdatedRowSchema).parse(rows).length === 0) {
    throw apiError('NOT_FOUND', 'No encontramos esa obra.')
  }
}

/**
 * Puts these projects on one terrain of their own, out of whatever terrain each
 * was on; one alone is separated from its terrain. From then on whoever works
 * on one of them reports to all of them.
 */
export async function setSiteGroup(event: H3Event, projectIds: string[]): Promise<void> {
  await change(
    event,
    Rpc.SET_SITE_GROUP,
    { p_project_ids: projectIds },
    {
      [Refusal.INVALID]: ['BAD_REQUEST', CANNOT_REGROUP],
      [Refusal.FORBIDDEN]: ['FORBIDDEN', NOT_ADMIN],
    },
  )
}

/**
 * Keeps a project in works whatever Solarverso says, or lets it go. Kept, it is
 * under construction at once; let go, the next daily copy decides.
 */
export async function setKeepsSiteWork(
  event: H3Event,
  projectId: string,
  keeps: boolean,
): Promise<void> {
  await change(
    event,
    Rpc.SET_KEEPS_SITE_WORK,
    { p_project_id: projectId, p_keeps: keeps },
    {
      [Refusal.INVALID]: ['NOT_FOUND', 'No encontramos esa obra.'],
      [Refusal.FORBIDDEN]: ['FORBIDDEN', NOT_ADMIN],
    },
  )
}

/** Replaces the regions a regional leader follows. */
export async function setLeaderRegions(
  event: H3Event,
  userId: string,
  regions: Region[],
): Promise<void> {
  await change(
    event,
    Rpc.SET_REGION_LEADER,
    { p_user_id: userId, p_regions: regions },
    {
      [Refusal.INVALID]: ['BAD_REQUEST', CANNOT_ASSIGN],
      [Refusal.FORBIDDEN]: ['FORBIDDEN', NOT_ADMIN],
    },
  )
}
