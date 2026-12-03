/**
 * The office's import of the staff list, as the page reads it: rows pasted from a spreadsheet (tab-separated),
 * the role worked out from the job title, the project looked up by its code. Pure: nothing here is sent, stored
 * or logged — the cédula lives in the form state until it is imported or cleared.
 */
import type { ProjectOption } from '~/features/assignments/types'
import type { ImportResult, ImportRow } from '~/features/people/types'
import { normalizeCedula } from '~/features/auth/cedula'
import { ClaimableRole, ImportOutcome, LinkOutcome } from '~/features/people/types'

/** Rows one call carries: the server and the database refuse more. */
export const IMPORT_CHUNK_SIZE = 300

const MIN_NAME_LENGTH = 3
const MAX_NAME_LENGTH = 120
const MAX_COMPANY_LENGTH = 80

/** The columns of a pasted row, in order; the fifth (project code) and the sixth (email account) are optional. */
const COLUMN_SEPARATOR = '\t'

const DIACRITICS = /\p{Diacritic}/gu

function plain(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS, '').toLowerCase()
}

/** The role a job title maps to, or null when the title is only for attendance and is not imported. */
export function roleOfJobTitle(title: string): ClaimableRole | null {
  const text = plain(title)
  if (text.includes('almacenista')) return ClaimableRole.STOREKEEPER
  if (text.includes('sst') || text.includes('hseq')) return ClaimableRole.SAFETY_OFFICER
  if (text.includes('residente')) return ClaimableRole.RESIDENT
  return null
}

/** One row as pasted, with its place (from 1) among the rows. */
export interface PastedRow {
  number: number
  name: string
  company: string
  cedula: string
  jobTitle: string
  projectCode: string
  /** The email account she already has, to join to her: empty when the row has none. */
  email: string
}

/** The cells of every line of pasted text, tabs between cells; a cell in quotes (as a spreadsheet wraps one with a tab, a quote or a line break in it) keeps them. */
function pastedCells(text: string): string[][] {
  const lines: string[][] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"' && cell === '') quoted = true
    else if (char === COLUMN_SEPARATOR) {
      cells.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      cells.push(cell)
      lines.push(cells)
      cells = []
      cell = ''
    } else cell += char
  }
  cells.push(cell)
  lines.push(cells)
  return lines
}

/** Rows of pasted text: blank lines are skipped, every cell trimmed, a missing cell is empty. */
export function parsePastedRows(text: string): PastedRow[] {
  const rows: PastedRow[] = []
  for (const line of pastedCells(text)) {
    if (line.every((cell) => cell.trim() === '')) continue
    const [name = '', company = '', cedula = '', jobTitle = '', projectCode = '', email = ''] = line.map((cell) => cell.trim())
    rows.push({ number: rows.length + 1, name, company, cedula, jobTitle, projectCode, email })
  }
  return rows
}

/**
 * What identifies a pasted row across edits of the text: her cédula, normalised (the one thing that is unique in a list)
 * or, when it is no cédula, what was typed. A choice made for a row is kept under this, so editing the text above it can
 * never hand the choice to another person.
 */
export function rowKey(row: Pick<PastedRow, 'cedula'>): string {
  return normalizeCedula(row.cedula) ?? `texto:${row.cedula}`
}

export enum ImportProblem {
  /** The name or the company is missing or out of range. */
  INCOMPLETE = 'incompleta',
  INVALID_CEDULA = 'cedula_invalida',
  /** The job title maps to no role and nobody chose one: attendance only. */
  NOT_IMPORTED = 'no_se_importa',
  /** The project code is none the office can see: the row can still be imported, without a project. */
  UNKNOWN_PROJECT = 'obra_desconocida',
}

/** A pasted row after the page has read it: what would be sent, and what is wrong with it. */
export interface PreviewRow extends PastedRow {
  /** What the choices made for this row hang on (`rowKey`). */
  key: string
  /** The role the job title maps to; null when it maps to none. */
  mappedRole: ClaimableRole | null
  /** The role that will be sent: the office's choice for this row, or the mapped one. */
  role: ClaimableRole | null
  project: ProjectOption | null
  problem: ImportProblem | null
}

/** Whether a problem keeps the row from being sent. An unknown project does not. */
export function blocksImport(problem: ImportProblem | null): boolean {
  return problem !== null && problem !== ImportProblem.UNKNOWN_PROJECT
}

/**
 * Reads the pasted rows: maps each job title to a role (unless the office chose one for that row, by its key),
 * looks up the project by its code, and names the first problem of each row.
 */
export function previewRows(
  pasted: PastedRow[],
  projects: ProjectOption[],
  overrides: ReadonlyMap<string, ClaimableRole> = new Map(),
): PreviewRow[] {
  const byCode = new Map(projects.map((project) => [plain(project.code), project]))
  return pasted.map((row) => {
    const mappedRole = roleOfJobTitle(row.jobTitle)
    const key = rowKey(row)
    const role = overrides.get(key) ?? mappedRole
    const project = row.projectCode === '' ? null : (byCode.get(plain(row.projectCode)) ?? null)
    return { ...row, key, mappedRole, role, project, problem: problemOf(row, role, project) }
  })
}

function problemOf(row: PastedRow, role: ClaimableRole | null, project: ProjectOption | null): ImportProblem | null {
  if (row.name.length < MIN_NAME_LENGTH || row.name.length > MAX_NAME_LENGTH) return ImportProblem.INCOMPLETE
  if (row.company.length < 1 || row.company.length > MAX_COMPANY_LENGTH) return ImportProblem.INCOMPLETE
  if (normalizeCedula(row.cedula) === null) return ImportProblem.INVALID_CEDULA
  if (role === null) return ImportProblem.NOT_IMPORTED
  if (row.projectCode !== '' && project === null) return ImportProblem.UNKNOWN_PROJECT
  return null
}

/** A row that goes to the server, keeping the number it has on the page to read the answer by. */
export interface SendableRow {
  number: number
  row: ImportRow
}

/** The rows with no blocking problem, ready to send. */
export function sendableRows(rows: PreviewRow[]): SendableRow[] {
  return rows.flatMap((row) => {
    const cedula = normalizeCedula(row.cedula)
    if (blocksImport(row.problem) || row.role === null || cedula === null) return []
    return [
      {
        number: row.number,
        row: {
          cedula,
          name: row.name,
          company: row.company,
          role: row.role,
          ...(row.project ? { projectId: row.project.id } : {}),
          ...(row.email === '' ? {} : { email: row.email }),
        },
      },
    ]
  })
}

/** Splits the list into the calls the server accepts. */
export function chunkRows<T>(rows: T[], size: number = IMPORT_CHUNK_SIZE): T[][] {
  const chunks: T[][] = []
  for (let start = 0; start < rows.length; start += size) chunks.push(rows.slice(start, start + size))
  return chunks
}

/** What came back for a row, by the number it has on the page. */
export interface RowOutcome {
  number: number
  outcome: ImportOutcome
  /** What became of the row's email: only when it had one. */
  emailOutcome?: LinkOutcome
}

/** Pairs a call's results (by their place in the call) with the numbers of the rows that call carried. */
export function outcomesOfChunk(chunk: SendableRow[], results: ImportResult[]): RowOutcome[] {
  return results.flatMap(({ index, outcome, emailOutcome }) => {
    const sent = chunk[index]
    return sent ? [{ number: sent.number, outcome, ...(emailOutcome ? { emailOutcome } : {}) }] : []
  })
}

/** How many rows ended in each outcome, in the order the outcomes are declared; none that did not happen. */
export function countOutcomes(outcomes: RowOutcome[]): { outcome: ImportOutcome; count: number }[] {
  return Object.values(ImportOutcome)
    .map((outcome) => ({ outcome, count: outcomes.filter((row) => row.outcome === outcome).length }))
    .filter(({ count }) => count > 0)
}

/** The rows that did not end in a person: the ones that are neither new nor already there. */
export function failedOutcomes(outcomes: RowOutcome[]): RowOutcome[] {
  return outcomes.filter(
    ({ outcome }) =>
      outcome !== ImportOutcome.CREATED &&
      outcome !== ImportOutcome.UPDATED &&
      outcome !== ImportOutcome.ALREADY_REGISTERED,
  )
}

/** The rows whose email was not joined: the person is registered all the same, and the office can join it by hand. */
export function emailFailures(outcomes: RowOutcome[]): RowOutcome[] {
  return outcomes.filter(({ emailOutcome }) => emailOutcome !== undefined && emailOutcome !== LinkOutcome.LINKED)
}
