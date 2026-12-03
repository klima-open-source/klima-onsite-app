/**
 * Reading Solarverso (Sun Factory), and the only file that knows how.
 *
 * Solarverso holds each project's schedule, supplies and procedures. The app
 * only reads it, with one account configured on the server — residents never
 * talk to it. Everything that comes back is parsed into the app's own types and
 * reduced to what the app shows: Solarverso also returns people's identity
 * numbers and emails, and those never leave this file.
 */
import type { H3Event } from 'h3'
import type {
  ScheduleActivity,
  ScheduleSupply,
  SolarversoProject,
  SolarversoReport,
} from '~/features/schedule/types'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { siteOf } from '~/features/reports/location'
import { isCalendarDay } from '~/features/schedule/progress'

/** Solarverso answers slowly or not at all some days; nothing here may wait forever. */
const SOLARVERSO_TIMEOUT_MS = 20_000

/** One report is a small answer: it gets less time than the list, so a slow Solarverso cannot eat the day's budget. */
export const REPORT_TIMEOUT_MS = 8_000

enum SolarversoPath {
  PROJECTS = '/solarverse/project_management/v2/',
  /** `/project/:id/activities/report_project/`: the report of one project. */
  PROJECT = '/project/',
}

const REPORT_PATH_TAIL = '/activities/report_project/'

const PAGE_SIZE = 100

/**
 * The account's token, shared by every request this server instance handles.
 * Module scope is safe here — and only here — because it does not depend on who
 * is asking: it is one service account, and nothing user-specific is stored.
 */
let token: { value: string; expiresAt: number } | null = null

/** Renew a little before Solarverso would refuse the token. */
const TOKEN_MARGIN_MS = 5 * 60 * 1000

const TokenSchema = z.object({ access: z.string() })

const nullableText = z.string().nullable().optional()
const nullableNumber = z.number().nullable().optional()

const SupplySchema = z.object({
  product_type: z.string(),
  tracking_state_name: nullableText,
  arrival_date: nullableText,
})

const ProjectSchema = z.object({
  id: z.number(),
  name: z.string(),
  base_name: nullableText,
  lat: nullableNumber,
  lon: nullableNumber,
  // A snowflake: only exact when it arrives as text.
  thread_discord: z.union([z.string(), z.number()]).nullable().optional(),
  state_description: nullableText,
  execution_phase_description: nullableText,
  project_percentage: nullableNumber,
  fpo_schedule: nullableText,
  fpo_contract: nullableText,
  contract_delay_days: nullableNumber,
  next_milestone: z
    .object({
      name: z.string(),
      percentage_progress: nullableNumber,
      expected_percentage_progress: nullableNumber,
      planned_end_date: nullableText,
      projected_end_date: nullableText,
      is_delayed: z.boolean().nullable().optional(),
    })
    .nullable()
    .optional(),
  products_tracking: z.record(z.string(), z.array(SupplySchema)).nullable().optional(),
  procedures: z
    .array(
      z.object({ name: z.string(), completeness: nullableNumber, active: z.boolean().optional() }),
    )
    .nullable()
    .optional(),
})

const ProjectPageSchema = z.object({
  results: z.array(z.unknown()),
  next: z.string().nullable().optional(),
})

export function isSolarversoConfigured(event: H3Event): boolean {
  const config = useRuntimeConfig(event)
  return config.solarversoUsername !== '' && config.solarversoPassword !== ''
}

/** `Minigranja 0054 - Magangué Occidente` → `0054` and `Magangué Occidente`. */
export function splitProjectName(
  name: string,
  baseName: string | null,
): { code: string; name: string } {
  const match = /^(?:Minigranja\s+)?(\d{4})\s*[-–]\s*(.+)$/.exec(name.trim())
  if (match?.[1] && match[2]) return { code: match[1], name: match[2].trim() }
  return { code: baseName || name.trim(), name: name.trim() }
}

function toProject(raw: z.infer<typeof ProjectSchema>): SolarversoProject {
  const { code, name } = splitProjectName(raw.name, raw.base_name ?? null)
  const milestone = raw.next_milestone

  return {
    id: raw.id,
    name,
    code,
    site: siteOf(raw.lat ?? null, raw.lon ?? null),
    discordThreadId: typeof raw.thread_discord === 'string' ? raw.thread_discord : null,
    state: raw.state_description ?? null,
    phase: raw.execution_phase_description ?? null,
    progress: raw.project_percentage ?? null,
    fpoSchedule: raw.fpo_schedule ?? null,
    fpoContract: raw.fpo_contract ?? null,
    contractDelayDays: raw.contract_delay_days ?? null,
    nextMilestone: milestone
      ? {
          name: milestone.name,
          progress: milestone.percentage_progress ?? null,
          expectedProgress: milestone.expected_percentage_progress ?? null,
          plannedEnd: milestone.planned_end_date ?? null,
          projectedEnd: milestone.projected_end_date ?? null,
          isDelayed: milestone.is_delayed ?? false,
        }
      : null,
    supplies: Object.values(raw.products_tracking ?? {})
      .flat()
      .map((supply) => ({
        product: supply.product_type,
        state: supply.tracking_state_name ?? null,
        arrivalDate: supply.arrival_date ?? null,
      })),
    pendingProcedures: (raw.procedures ?? [])
      .filter((procedure) => procedure.active !== false && (procedure.completeness ?? 0) < 100)
      .map((procedure) => procedure.name),
  }
}

async function accessToken(event: H3Event, renew = false): Promise<string> {
  if (!renew && token && token.expiresAt > Date.now()) return token.value

  const config = useRuntimeConfig(event)
  const response = TokenSchema.parse(
    await $fetch<unknown>(config.solarversoAuthUrl, {
      method: 'POST',
      body: { username: config.solarversoUsername, password: config.solarversoPassword },
      signal: AbortSignal.timeout(SOLARVERSO_TIMEOUT_MS),
    }),
  )

  token = { value: response.access, expiresAt: Date.now() + tokenLifetime(response.access) }
  return token.value
}

/** Read from the token itself; an hour when it cannot be read. */
function tokenLifetime(jwt: string): number {
  try {
    const payload: unknown = JSON.parse(
      atob((jwt.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')),
    )
    const exp = (payload as { exp?: unknown }).exp
    if (typeof exp === 'number') return Math.max(exp * 1000 - Date.now() - TOKEN_MARGIN_MS, 0)
  } catch {
    // Fall through to the default.
  }
  return 60 * 60 * 1000
}

/** GET with the account's token, signing in again once if Solarverso refuses it. */
async function get(
  event: H3Event,
  url: string,
  options: { timeoutMs?: number; signAgain?: boolean } = {},
): Promise<unknown> {
  const { timeoutMs = SOLARVERSO_TIMEOUT_MS, signAgain = true } = options
  const request = (bearer: string) =>
    $fetch<unknown>(url, {
      baseURL: useRuntimeConfig(event).solarversoApiUrl,
      headers: { Authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(timeoutMs),
    })

  try {
    return await request(await accessToken(event))
  } catch (err) {
    if (!signAgain || !isSolarversoRefusal(err)) throw err
    return request(await accessToken(event, true))
  }
}

/** Solarverso refused the account: 401 or 403. */
export function isSolarversoRefusal(err: unknown): boolean {
  const status = (err as { response?: { status?: number } }).response?.status
  return status === 401 || status === 403
}

/**
 * Every project in Solarverso, by id. Read only by the daily job and the admin's
 * button (`sync-solarverso.ts`), never while a request waits. Rows that do not
 * parse are skipped and logged rather than failing the lot: one odd project
 * must not hide the rest.
 */
export async function listSolarversoProjects(
  event: H3Event,
): Promise<Map<number, SolarversoProject>> {
  const projects = new Map<number, SolarversoProject>()
  let next: string | null = `${SolarversoPath.PROJECTS}?page_size=${PAGE_SIZE}`

  const origin = new URL(useRuntimeConfig(event).solarversoApiUrl).origin
  while (next) {
    // The next page arrives as a full URL. Follow it only to Solarverso itself:
    // the account's token travels with every request.
    if (/^https?:/i.test(next) && new URL(next).origin !== origin) {
      throw new Error(`Solarverso pointed pagination at another host: ${new URL(next).origin}`)
    }
    const page = ProjectPageSchema.parse(await get(event, next))
    for (const row of page.results) {
      const parsed = ProjectSchema.safeParse(row)
      if (parsed.success) projects.set(parsed.data.id, toProject(parsed.data))
      else logger.error('solarverso', parsed.error)
    }
    next = page.next ?? null
  }

  return projects
}

// ─── The project report ──────────────────────────────────────────────────────

/** Solarverso's name of the group whose activities the app shows; the engineering group is left out. */
const CONSTRUCTION_GROUP = 'estado de construcción'
const PERCENT_MAX = 100
const MAX_ACTIVITIES = 200
const MAX_SUPPLIES = 60
const NAME_MAX = 120
const EDT_MAX = 24
const SUPPLY_TEXT_MAX = 240
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}/
/** Line breaks, tabs and the marks that turn text around (U+202A–202E, U+2066–2069): a supply is one line. */
function isControl(code: number): boolean {
  return code <= 0x1f || code === 0x7f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
}

function withoutControl(text: string): string {
  return Array.from(text, (character) => (isControl(character.codePointAt(0) ?? 0) ? ' ' : character)).join('')
}
const EDT_PATTERN = /^\d+(\.\d+)*$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Trimmed and cut to `max`; null when it is not text or is empty. */
function capped(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = withoutControl(value).trim().slice(0, max).trim()
  return text === '' ? null : text
}

function percentOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(PERCENT_MAX, Math.max(0, value))
}

/** Compares two breakdown numbers («6.1.6») segment by segment, as numbers; one without a number goes last. */
export function compareEdt(a: string, b: string): number {
  if (a === '' || b === '') return a === b ? 0 : a === '' ? 1 : -1
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? -1) - (right[i] ?? -1)
    if (difference !== 0) return difference
  }
  return 0
}

function toActivities(groups: unknown): ScheduleActivity[] {
  if (!Array.isArray(groups)) return []
  const group = groups.find(
    (candidate) => isRecord(candidate) && capped(candidate.title, NAME_MAX)?.toLowerCase() === CONSTRUCTION_GROUP,
  )
  if (!isRecord(group) || !Array.isArray(group.items)) return []
  const activities: ScheduleActivity[] = []
  for (const item of group.items.slice(0, MAX_ACTIVITIES)) {
    if (!isRecord(item)) continue
    const name = capped(item.name, NAME_MAX)
    const progress = percentOf(item.percentage)
    if (name === null || progress === null) continue
    const edt = capped(item.edt, EDT_MAX)
    activities.push({ name, edt: edt !== null && EDT_PATTERN.test(edt) ? edt : '', progress })
  }
  return activities.sort((a, b) => compareEdt(a.edt, b.edt))
}

function toSupplies(supplies: unknown): ScheduleSupply[] {
  if (!isRecord(supplies)) return []
  const rows: ScheduleSupply[] = []
  for (const [key, value] of Object.entries(supplies)) {
    const name = capped(key, NAME_MAX)
    const text = capped(value, SUPPLY_TEXT_MAX)
    if (name !== null && text !== null) rows.push({ name, text })
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'es')).slice(0, MAX_SUPPLIES)
}

/**
 * Solarverso's project report, reduced to what the app shows. Every part is read on its own and one that does not fit
 * is left out, so an odd report never throws. It is null when there is no `result` to read, and when what was read is
 * nothing useful (no construction activity, no supply and no operation date): such a report must not replace one that
 * was good. The engineering group, the procedures, the policies and the evidence link are not read.
 */
export function parseProjectReport(raw: unknown): SolarversoReport | null {
  if (!isRecord(raw) || !isRecord(raw.result)) return null
  const { result } = raw
  const prefix = typeof result.fpo === 'string' ? DAY_PATTERN.exec(result.fpo.trim())?.[0] : undefined
  const report: SolarversoReport = {
    plannedOperationDate: prefix !== undefined && isCalendarDay(prefix) ? prefix : null,
    progress: percentOf(result.project_progress),
    activities: toActivities(result.activities_percentage),
    supplies: toSupplies(result.supplies),
  }
  const useful =
    report.activities.length > 0 || report.supplies.length > 0 || report.plannedOperationDate !== null
  return useful ? report : null
}

/**
 * The report of one project, read like the list: with the account's token, never while a request waits. Null when the
 * answer has no report in it; a refusal or a failure throws, and the sync logs it and keeps the report it had.
 */
export async function fetchSolarversoReport(
  event: H3Event,
  solarversoId: number,
): Promise<SolarversoReport | null> {
  // No second sign-in on a refusal: the daily job reads it as «this account may not», not as an expired token.
  return parseProjectReport(
    await get(event, `${SolarversoPath.PROJECT}${solarversoId}${REPORT_PATH_TAIL}`, {
      timeoutMs: REPORT_TIMEOUT_MS,
      signAgain: false,
    }),
  )
}
